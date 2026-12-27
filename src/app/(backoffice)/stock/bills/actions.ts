"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { withSuccessFeedback } from "@/lib/action-feedback";
import { requireStockStaff } from "@/lib/supabase/staff";
import { salesFailure, salesMutation } from "@/lib/sales/mutations";
import { parseMoney } from "@/lib/sales/money";
import { parseQuantity } from "@/lib/stock/opening-input";
import { reverseDocument, type ReversalState } from "@/lib/stock/reversal";
import { parseUnitPrice } from "@/lib/stock/unit-price";
import { checkDuplicate, stockBill, supplierVatDefault } from "@/lib/stock/bills";
import { stockSlip } from "@/lib/stock/issue";
import { thaiShortDate } from "@/lib/stock/cost-view";
import { slipHref } from "../slips/slip-href";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";

const invalid = { error: "กรุณาตรวจสอบข้อมูลในแบบฟอร์ม" };
const version = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const draftContext = z.object({ id: z.uuid().nullable(), version: version.nullable(), requestId: z.uuid() });
const billContext = z.object({ id: z.uuid(), version, requestId: z.uuid() });
const header = z.object({
  supplierId: z.string(), billNo: z.string().max(200), billDate: z.string(), vatMode: z.string(), invoiceVat: z.string(),
});
const formLines = z.array(z.object({
  kind: z.enum(["material", "expense", "discount"]), productId: z.string(), categoryId: z.string(), quantity: z.string(),
  price: z.string(), discount: z.string(), projectId: z.string(), plotId: z.string(),
})).max(300);

const satang = (text: string) => { try { return parseMoney(text); } catch { return undefined; } };
const blank = (text: string) => text.trim() === "" ? null : text.trim();

type Session = Awaited<ReturnType<typeof requireStockStaff>>;
async function saveDraft(session: Session, ctx: unknown, rawHeader: unknown, rawLines: unknown): Promise<{ id: string } | ActionState> {
  const ids = draftContext.safeParse(ctx);
  const head = header.safeParse(rawHeader);
  const rows = formLines.safeParse(rawLines);
  if (!ids.success || !head.success || !rows.success) return invalid;
  const invoice = head.data.invoiceVat.trim() === "" ? "0" : satang(head.data.invoiceVat);
  if (invoice === undefined) return { error: "VAT ตามบิลไม่ถูกต้อง กรุณาใส่เป็นบาท ทศนิยมไม่เกิน 2 ตำแหน่ง" };
  const lines = [];
  for (const [index, row] of rows.data.entries()) {
    const where = `บรรทัดที่ ${index + 1}`;
    const base = { kind: row.kind, project_id: blank(row.projectId), plot_id: blank(row.plotId) };
    if (row.kind === "discount") {
      const amount = satang(row.discount);
      if (!amount || amount === "0") return { error: `${where}: กรุณาใส่ยอดส่วนลดเป็นบาท (มากกว่า 0)` };
      lines.push({ ...base, discount_cents: amount });
      continue;
    }
    const price = parseUnitPrice(row.price);
    if (price === null) return { error: `${where}: ราคาต่อหน่วยต้องเป็นตัวเลข ทศนิยมไม่เกิน 4 ตำแหน่ง` };
    const quantity = parseQuantity(row.quantity, 3);
    if (!quantity) return { error: `${where}: กรุณาใส่จำนวนมากกว่า 0 (ทศนิยมไม่เกิน 3 ตำแหน่ง)` };
    lines.push({ ...base, product_id: blank(row.productId), expense_category_id: blank(row.categoryId), quantity, unit_price_centi: price });
  }
  const result = await session.supabase.rpc("stock_save_bill_draft", {
    p_id: ids.data.id, p_version: ids.data.version, p_request_id: ids.data.requestId, p_lines: lines,
    p_header: { supplier_id: blank(head.data.supplierId), supplier_bill_no: blank(head.data.billNo), bill_date: blank(head.data.billDate),
      vat_mode: blank(head.data.vatMode), invoice_vat_cents: invoice },
  });
  if (result.error) return salesFailure(result.error, {}, session.staff);
  const saved = z.object({ id: z.uuid() }).safeParse(result.data);
  if (!saved.success) return { error: "บันทึกแล้วแต่โหลดบิลไม่ได้ กรุณาเปิดหน้ารายการบิลใหม่" };
  revalidatePath("/stock", "layout");
  return saved.data;
}

// From the bill page: a new draft lands on its own page.
export async function saveBillDraft(ctx: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStockStaff(true);
  let rawHeader: unknown, rawLines: unknown;
  try { rawHeader = JSON.parse(String(form.get("header") ?? "{}")); rawLines = JSON.parse(String(form.get("lines") ?? "[]")); } catch { return invalid; }
  const saved = await saveDraft(session, ctx, rawHeader, rawLines);
  if ("error" in saved) return saved;
  redirect(withSuccessFeedback(`/stock/bills/${saved.id}`, "stock_save_bill_draft"));
}

/** From the record dialog, which still has the photo to attach before it goes to the draft. */
export async function createBillDraft(input: { requestId: string; header: unknown; lines: unknown }): Promise<{ id: string } | ActionState> {
  const session = await requireStockStaff(true);
  return saveDraft(session, { id: null, version: null, requestId: input?.requestId }, input?.header, input?.lines);
}

export async function deleteBillDraft(ctx: unknown): Promise<ActionState> {
  const session = await requireStockStaff(true);
  const ids = billContext.safeParse(ctx);
  if (!ids.success) return invalid;
  return salesMutation(session, "stock_delete_bill_draft", { p_id: ids.data.id, p_version: ids.data.version, p_request_id: ids.data.requestId }, "/stock/bills");
}

export async function confirmBill(ctx: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStockStaff(true);
  const ids = billContext.safeParse(ctx);
  if (!ids.success) return invalid;
  if (form.get("confirm_operation") !== "on") return { error: "กรุณาติ๊กยืนยันว่าบิลนี้ถูกต้อง" };
  const late = z.string().trim().max(500).safeParse(form.get("late_reason") ?? "");
  if (!late.success) return { error: "เหตุผลที่ลงบิลย้อนหลังต้องไม่เกิน 500 ตัวอักษร" };
  const overrides = [];
  for (const [key, value] of form.entries()) {
    if (!key.startsWith("override:") || value !== "on") continue;
    const lineId = key.slice("override:".length);
    const reason = z.string().trim().min(1).max(500).safeParse(form.get(`reason:${lineId}`) ?? "");
    if (!z.uuid().safeParse(lineId).success || !reason.success) return { error: "กรุณาระบุเหตุผล (ไม่เกิน 500 ตัวอักษร) ของบรรทัดที่เลือกนับเข้าคลัง" };
    overrides.push({ line_id: lineId, reason: reason.data });
  }
  return salesMutation(session, "stock_confirm_bill", {
    p_id: ids.data.id, p_version: ids.data.version, p_acknowledge_duplicate: form.get("acknowledge_duplicate") === "on",
    p_late_reason: late.data || null, p_overrides: overrides, p_request_id: ids.data.requestId,
  }, `/stock/bills/${ids.data.id}`);
}

const lookup = z.object({ supplierId: z.uuid(), billNo: z.string().max(200) });
/** For the editor: the supplier's VAT default and any confirmed bill with the same supplier bill number. Read-only. */
export async function lookupSupplier(input: unknown) {
  const { supabase } = await requireStockStaff(true);
  const parsed = lookup.safeParse(input);
  if (!parsed.success) return { vatDefault: null, duplicates: [] };
  const [vatDefault, duplicates] = await Promise.all([
    supplierVatDefault(supabase, parsed.data.supplierId),
    parsed.data.billNo.trim() ? checkDuplicate(supabase, parsed.data.supplierId, parsed.data.billNo) : Promise.resolve([]),
  ]);
  return { vatDefault, duplicates };
}

// Browser upload first (evidence-files.tsx), then these. They stay where they are: the dialog over the cost list uses them too. Each call carries its own request id: one page can attach several files.
const attachInput = z.object({ id: z.uuid(), path: z.string().max(200), requestId: z.uuid() });
export async function attachBillFile(input: unknown): Promise<ActionState> {
  const session = await requireStockStaff(true);
  const parsed = attachInput.safeParse(input);
  if (!parsed.success) return invalid;
  return salesMutation(session, "stock_attach_bill_file", { p_bill_id: parsed.data.id, p_path: parsed.data.path, p_request_id: parsed.data.requestId }, "stay");
}

const detachInput = z.object({ id: z.uuid(), fileId: z.uuid(), reason: z.string().max(1000), requestId: z.uuid() });
export async function detachBillFile(input: unknown): Promise<ActionState> {
  const session = await requireStockStaff(true);
  const parsed = detachInput.safeParse(input);
  if (!parsed.success) return invalid;
  return salesMutation(session, "stock_detach_bill_file", { p_file_id: parsed.data.fileId, p_reason: parsed.data.reason.trim() || null, p_request_id: parsed.data.requestId }, "stay");
}

// Executive-only; the RPC checks. When issue slips took goods of this bill, the answer says what each took and where to start cancelling them.
export async function reverseBill(input: { id: string; reason: string; requestId: string }): Promise<ReversalState> {
  const session = await requireStockStaff(true);
  const state = await reverseDocument(session, "stock_reverse_bill", "p_bill_id", input, "stay");
  if (!state.dependents?.length) return state;
  const [bill, ...slips] = await Promise.all([stockBill(session.supabase, input.id), ...state.dependents.map(item => stockSlip(session.supabase, item.id))]);
  const dependents = state.dependents.map((item, index) => {
    const slip = slips[index];
    return !slip ? item : { ...item, items: slip.lines.filter(line => line.lot_doc_number === bill?.number).map(line => `${line.product_name} ${Number(line.quantity).toFixed(line.qty_decimals)} ${line.unit_label}`),
      detail: `เบิกให้${slip.site_name ?? slip.project_code} เมื่อ ${thaiShortDate(new Date(slip.created_at).toLocaleDateString("sv-SE", { timeZone: "Asia/Bangkok" }))}` };
  });
  return { ...state, dependents, startHref: slipHref(input.id, dependents.map(item => item.id)) };
}
