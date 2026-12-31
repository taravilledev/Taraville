"use server";

import { z } from "zod";
import { requireStaff } from "@/lib/supabase/staff";
import { parseMoney } from "@/lib/sales/money";
import { designPackages, designTierForArea, sumDesignInstalments } from "@/lib/sales/design-fees";
import { agreementFormInput } from "@/lib/sales/agreement-inputs";
import { companyAccountsSchema, issuerSettingsHref, paymentContactMax } from "@/lib/sales/billing-note";
import { financialSchema } from "@/lib/sales/financial-models";
import { addressPartKeys } from "@/lib/sales/models";
import { salesMutation } from "@/lib/sales/mutations";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";

const identity = z.object({ id: z.uuid(), version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER), requestId: z.uuid(), returnTab: z.literal("money").optional() });
const invalid = { error: "กรุณาตรวจสอบข้อมูลในแบบฟอร์ม" };
export async function withdrawPayment(context: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStaff(true);
  const parsed = identity.safeParse(context);
  const reason = z.string().trim().min(1).max(1000).safeParse(form.get("reason"));
  if (!parsed.success || !reason.success || form.get("confirmed") !== "on") return invalid;
  return salesMutation(session, "sales_reject_pending_payment", {
    p_payment_request_id: parsed.data.id, p_version: parsed.data.version,
    p_request_id: parsed.data.requestId, p_reason: reason.data,
  }, parsed.data.returnTab === "money" ? "finance" : "case");
}
export async function correctPayment(context: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStaff(true);
  const parsed = identity.safeParse(context);
  const fields = z.object({ reason: z.string().trim().min(1).max(1000), amount: z.string(), proof: z.string().min(1).max(200) }).safeParse({
    reason: form.get("reason"), amount: form.get("amount"), proof: form.get("proof_path"),
  });
  if (!parsed.success || !fields.success || form.get("confirmed") !== "on") return invalid;
  let amount: string;
  try { amount = parseMoney(fields.data.amount); } catch { return { error: "ตรวจสอบยอดรับจริงที่ถูกต้อง" }; }
  return salesMutation(session, "sales_correct_payment", {
    p_document_id: parsed.data.id, p_version: parsed.data.version, p_request_id: parsed.data.requestId,
    p_amount_cents: amount, p_reason: fields.data.reason, p_evidence_path: fields.data.proof,
  }, parsed.data.returnTab === "money" ? "finance" : "case");
}
export async function correctReceipt(context: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStaff(true);
  const parsed = identity.safeParse(context);
  const fields = z.object({ reason: z.string().trim().min(1).max(1000), description: z.string().trim().max(1000) }).safeParse({
    reason: form.get("reason"), description: form.get("description") ?? "",
  });
  if (!parsed.success || !fields.success || form.get("confirmed") !== "on") return invalid;
  return salesMutation(session, "sales_correct_receipt", {
    p_document_id: parsed.data.id, p_version: parsed.data.version, p_request_id: parsed.data.requestId,
    p_reason: fields.data.reason, p_description: fields.data.description || null,
  }, parsed.data.returnTab === "money" ? "finance" : "case");
}
export async function saveDesign(context: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStaff(true); const parsed = identity.safeParse(context);
  const input = z.object({ usable_area: z.string().regex(/^(?:\d{1,9}(?:\.\d{1,3})?)?$/),
    tier: z.enum(["under150", "under200", "under250", "upto300", "custom"]), note: z.string().max(3000) }).safeParse({
    usable_area: form.get("usable_area"), tier: form.get("tier"), note: form.get("note") ?? "",
  });
  if (!parsed.success || !input.success) return invalid;
  const tier = designTierForArea(input.data.usable_area);
  if (!tier) return { error: "กรอกพื้นที่ใช้สอยจริงมากกว่า 0 ตร.ม. และทศนิยมไม่เกิน 3 ตำแหน่งก่อนบันทึก" };
  const isFree = form.get("free") === "on";
  let instalments = isFree ? ["0", "0", "0"] : undefined;
  if (!isFree && form.get("custom") === "on") {
    try { instalments = [1, 2, 3].map(index => { const value = form.get(`instalment_${index}`);
      if (typeof value !== "string") throw new Error("invalid_money"); return parseMoney(value); }); }
    catch { return { error: "กรอกยอดเงินทั้ง 3 งวดเป็นบาท ทศนิยมไม่เกิน 2 ตำแหน่ง" }; }
  }
  const standard = designPackages.find(item => item.id === tier);
  if (instalments && standard && !isFree) {
    const total = sumDesignInstalments(instalments);
    if (total !== BigInt(standard.total * 100)) {
      // A previously agreed non-standard total can still be split differently.
      const result = await session.supabase.rpc("sales_financial_detail", { p_case_id: parsed.data.id });
      const finance = financialSchema.safeParse(result.data);
      const saved = finance.success && finance.data.version === parsed.data.version ? finance.data.design_plan : null;
      if (result.error || saved?.tier !== tier || BigInt(saved.total_cents) !== total) {
        return { error: "ยอดรวมทั้ง 3 งวดต้องเท่ากับค่าออกแบบรวมของแพ็กเกจ" };
      }
    }
  }
  return salesMutation(session, "sales_save_design_plan", { p_case_id: parsed.data.id, p_version: parsed.data.version,
    p_request_id: parsed.data.requestId, p_input: { ...input.data, tier, ...(instalments ? { instalments } : {}) } }, "design");
}
export async function preparePayment(context: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStaff(true); const parsed = identity.safeParse(context);
  const input = z.object({ kind: z.enum(["design_fee", "booking", "instalment", "unallocated"]),
    method: z.enum(["cash", "transfer", "cheque"]), paid_date: z.iso.date(), payer_name: z.string().trim().min(1).max(300),
    description: z.string().trim().min(1).max(1000), proof_path: z.string().max(200), invoice_id: z.union([z.uuid(), z.literal("")]),
    amount: z.string().min(1) }).safeParse(Object.fromEntries(["kind", "method", "paid_date", "payer_name", "description", "proof_path", "invoice_id", "amount"].map(key => [key, form.get(key) ?? ""])));
  if (!parsed.success || !input.success) return invalid;
  let amount: string; try { amount = parseMoney(input.data.amount); } catch { return { error: "กรอกยอดเงินเป็นบาท ทศนิยมไม่เกิน 2 ตำแหน่ง" }; }
  const isDown = form.get("is_down") === "true";
  const instalment = z.uuid().optional().safeParse(form.get("instalment_id") ?? undefined);
  const clearsFirst = z.enum(["house", "charges"]).optional().safeParse(form.get("clears_first") ?? undefined);
  if (!instalment.success || !clearsFirst.success) return invalid;
  const isTransfer = form.get("is_transfer") === "true";
  // The tick is asked only of someone who may confirm money; the database checks the rights again.
  const isReceived = form.get("funds_confirmed") === "on";
  const { amount: _amount, ...fields } = input.data; void _amount;
  return salesMutation(session, isReceived ? "sales_receive_payment" : "sales_prepare_payment", { p_case_id: parsed.data.id, p_version: parsed.data.version,
    p_request_id: parsed.data.requestId, ...(isReceived ? { p_funds_confirmed: true } : {}),
    p_input: { ...fields, amount_cents: amount, ...(isDown ? { is_down: true } : {}), ...(instalment.data ? { instalment_id: instalment.data } : {}),
      ...(isTransfer ? { is_transfer: true, clears_first: clearsFirst.data ?? null } : {}) } }, parsed.data.returnTab === "money" ? "finance" : "case");
}
export async function confirmPayment(context: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStaff(true); const parsed = identity.safeParse(context);
  if (!parsed.success || form.get("funds_confirmed") !== "on") return { error: "ต้องยืนยันว่าได้รับเงินจริงแล้วก่อนออกใบเสร็จ" };
  return salesMutation(session, "sales_confirm_payment", { p_payment_request_id: parsed.data.id, p_version: parsed.data.version,
    p_funds_confirmed: true, p_request_id: parsed.data.requestId }, parsed.data.returnTab === "money" ? "finance" : "case");
}
export async function saveIssuer(context: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStaff(true);
  const parsed = z.object({ brand: z.enum(["BAAN_KUNAPAP", "TARAVILLE"]), version: z.number().int().nonnegative(), requestId: z.uuid(),
    caseId: z.uuid().optional() }).safeParse(context); // the project whose page sent this person here, for the way back
  const input = z.object({ legal_name: z.string().trim().min(1).max(300), address: z.string().trim().min(1).max(3000),
    tax_id: z.string().max(40), contact: z.string().max(500), signer_name: z.string().trim().max(200), contract_text: z.string().max(100000), contract_text_approved: z.boolean(),
    address_parts: z.object(Object.fromEntries(addressPartKeys.map(key => [key, z.string().trim().max(200)]))).optional() }).safeParse({
    ...Object.fromEntries(["legal_name", "address", "tax_id", "contact", "signer_name", "contract_text"].map(key => [key, form.get(key) ?? ""])),
    contract_text_approved: parsed.data?.brand === "BAAN_KUNAPAP" && form.get("contract_text_approved") === "on",
    // Absent on the forms that do not show it; the database then keeps the saved one.
    address_parts: form.has("address_house_no") ? Object.fromEntries(addressPartKeys.map(key => [key, form.get(`address_${key}`) ?? ""])) : undefined,
  });
  // The same for where customers pay: only the form of the accounts sends them.
  const payment = z.object({ payment_accounts: companyAccountsSchema, payment_contact: z.string().trim().max(paymentContactMax) }).safeParse({
    payment_accounts: agreementFormInput(form.get("payment_accounts")), payment_contact: form.get("payment_contact") });
  if (!parsed.success || !input.success) return invalid;
  if (form.has("payment_accounts") && !payment.success) return { error: "กรอกชื่อบัญชีและเลขที่บัญชีให้ครบ อย่างน้อย 1 ธนาคาร" };
  return salesMutation(session, "sales_save_issuer", { p_brand: parsed.data.brand, p_version: parsed.data.version,
    p_input: { ...input.data, ...payment.data }, p_request_id: parsed.data.requestId }, form.has("stay") ? "stay" : issuerSettingsHref(parsed.data.brand, parsed.data.caseId));
}
