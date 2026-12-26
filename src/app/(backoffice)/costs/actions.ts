"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireStockStaff } from "@/lib/supabase/staff";
import { salesFailure, salesMutation } from "@/lib/sales/mutations";
import { COMPANY_CODES, COST_GROUPS } from "@/lib/stock/cost-view";
import { bangkokToday, isPaidDate, PAID_DATE_RULE, paymentAmounts, WITHHOLDING_MODES, type PaymentProblem } from "@/lib/stock/payment-input";
import { reverseDocument, type ReversalState } from "@/lib/stock/reversal";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";

const invalid = { error: "กรุณาตรวจสอบข้อมูลในแบบฟอร์ม" };
const blankOr = <T extends z.ZodType>(schema: T) => z.union([z.literal(""), schema]);
const day = z.iso.date();

const paymentSchema = z.object({
  requestId: z.uuid(), isDuplicateOk: z.boolean(),
  fields: z.object({
    projectId: z.uuid(), plotId: blankOr(z.uuid()), categoryId: z.uuid(), payee: z.string().trim().min(1).max(200), detail: z.string().trim().max(500),
    claimedOn: day, isPaid: z.boolean(), paidOn: blankOr(day), mode: z.enum(WITHHOLDING_MODES), amount: z.string().max(30), hasVat: z.boolean(), vat: z.string().max(30), withheld: z.string().max(30),
    taxBillCompany: blankOr(z.enum(COMPANY_CODES)),
  }),
});
export type RecordState = { id: string } | { error: string; field?: PaymentProblem["field"]; isDuplicate?: boolean };

/** The drawer stays open for the next row, so this returns the new payment instead of redirecting. */
export async function recordPayment(input: unknown): Promise<RecordState> {
  const session = await requireStockStaff(true);
  const parsed = paymentSchema.safeParse(input);
  if (!parsed.success) return invalid;
  const { fields, requestId, isDuplicateOk } = parsed.data;
  const amounts = paymentAmounts(fields, bangkokToday());
  if ("error" in amounts) return amounts;
  const { data, error } = await session.supabase.rpc("stock_record_project_payment", {
    p_project_id: fields.projectId, p_plot_id: fields.plotId || null, p_expense_category_id: fields.categoryId, p_payee: fields.payee, p_detail: fields.detail || null,
    p_claimed_on: fields.claimedOn, p_is_paid: fields.isPaid, p_paid_on: fields.isPaid ? fields.paidOn || null : null, p_net_cents: amounts.netCents, p_withheld_cents: amounts.withheldCents, p_vat_cents: amounts.vatCents,
    p_tax_bill_company: fields.taxBillCompany || null, p_acknowledge_duplicate: isDuplicateOk, p_request_id: requestId,
  });
  if (error) return { error: salesFailure(error, {}, session.staff).error, isDuplicate: error.message === "duplicate_project_payment" };
  const saved = z.object({ id: z.uuid() }).safeParse(data);
  if (!saved.success) return { error: "บันทึกแล้วแต่โหลดรายการไม่ได้ กรุณาโหลดหน้าใหม่ก่อนบันทึกอีกครั้ง" };
  revalidatePath("/costs", "layout");
  revalidatePath("/stock", "layout");
  revalidatePath("/summary");
  revalidatePath("/reports", "layout");
  return saved.data;
}

const subTypeSchema = z.object({ label: z.string().trim().min(1).max(100), group: z.enum(COST_GROUPS), code: z.string().trim().max(10), requestId: z.uuid() });
export async function addSubType(input: unknown): Promise<{ id: string } | { error: string }> {
  const session = await requireStockStaff(true);
  const parsed = subTypeSchema.safeParse(input);
  if (!parsed.success) return { error: "กรุณาใส่ชื่อประเภทย่อย ไม่เกิน 100 ตัวอักษร" };
  const { data, error } = await session.supabase.rpc("stock_add_expense_sub_type", {
    p_label: parsed.data.label, p_cost_group: parsed.data.group, p_account_code: parsed.data.code || null, p_request_id: parsed.data.requestId,
  });
  if (error) return { error: salesFailure(error, {}, session.staff).error };
  const saved = z.object({ id: z.uuid() }).safeParse(data);
  if (!saved.success) return { error: "เพิ่มแล้วแต่โหลดรายการไม่ได้ กรุณาโหลดหน้าใหม่" };
  revalidatePath("/costs", "layout");
  revalidatePath("/stock", "layout");
  return saved.data;
}

const settleSchema = z.object({ id: z.uuid(), paidOn: day, requestId: z.uuid() });
/** Marks a payment that was recorded as waiting as paid, from the dialog or the payment's own page. */
export async function settlePayment(input: unknown): Promise<ActionState> {
  const session = await requireStockStaff(true);
  const parsed = settleSchema.safeParse(input);
  if (!parsed.success || !isPaidDate(parsed.data.paidOn, bangkokToday())) return { error: PAID_DATE_RULE };
  return salesMutation(session, "stock_settle_project_payment", { p_payment_id: parsed.data.id, p_paid_on: parsed.data.paidOn, p_request_id: parsed.data.requestId }, "stay");
}

const attachSchema = z.object({ id: z.uuid(), path: z.string().max(200), requestId: z.uuid() });
/** Used from the drawer, the dialog over the list and the payment's own page, so all three below stay where they are. */
export async function attachPaymentFile(input: unknown): Promise<ActionState> {
  const session = await requireStockStaff(true);
  const parsed = attachSchema.safeParse(input);
  if (!parsed.success) return invalid;
  return salesMutation(session, "stock_attach_payment_file", { p_payment_id: parsed.data.id, p_path: parsed.data.path, p_request_id: parsed.data.requestId }, "stay");
}

const detachSchema = z.object({ id: z.uuid(), fileId: z.uuid(), reason: z.string().max(1000), requestId: z.uuid() });
export async function detachPaymentFile(input: unknown): Promise<ActionState> {
  const session = await requireStockStaff(true);
  const parsed = detachSchema.safeParse(input);
  if (!parsed.success) return invalid;
  return salesMutation(session, "stock_detach_payment_file", { p_file_id: parsed.data.fileId, p_reason: parsed.data.reason.trim() || null, p_request_id: parsed.data.requestId }, "stay");
}

// Executive-only; the RPC checks.
export async function reversePayment(input: unknown): Promise<ReversalState> {
  return reverseDocument(await requireStockStaff(true), "stock_reverse_project_payment", "p_payment_id", input, "stay");
}
