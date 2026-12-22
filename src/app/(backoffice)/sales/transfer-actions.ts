"use server";

import { z } from "zod";
import { requireStaff } from "@/lib/supabase/staff";
import { salesMutation } from "@/lib/sales/mutations";
import { parseMoney } from "@/lib/sales/money";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";

const identity = z.object({ id: z.uuid(), version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER), requestId: z.uuid() });
const moneyError = { error: "กรอกยอดเงินเป็นบาท ทศนิยมไม่เกิน 2 ตำแหน่ง" };
const cents = (raw: FormDataEntryValue | null) => typeof raw === "string" && raw.trim() ? parseMoney(raw) : "0";

export async function addDownPayment(context: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStaff(true);
  const parsed = identity.safeParse(context);
  if (!parsed.success) return { error: "คำขอนี้ไม่ถูกต้อง กรุณาเปิดหน้าใหม่" };
  let amount; try { amount = cents(form.get("amount")); } catch { return moneyError; }
  return salesMutation(session, "sales_add_down_payment", { p_case_id: parsed.data.id, p_version: parsed.data.version,
    p_amount_cents: amount, p_request_id: parsed.data.requestId }, "case");
}

export async function changeDownPlan(mode: "merge" | "restore", context: unknown): Promise<ActionState> {
  const session = await requireStaff(true);
  const parsed = identity.safeParse(context);
  const name = z.enum(["merge", "restore"]).safeParse(mode);
  if (!parsed.success || !name.success) return { error: "คำขอนี้ไม่ถูกต้อง กรุณาเปิดหน้าใหม่" };
  return salesMutation(session, name.data === "merge" ? "sales_merge_down_payments" : "sales_restore_down_payments",
    { p_case_id: parsed.data.id, p_version: parsed.data.version, p_request_id: parsed.data.requestId }, "case");
}

export async function setTransferAmount(context: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStaff(true);
  const parsed = identity.safeParse(context);
  const note = z.string().trim().max(1000).safeParse(form.get("note") ?? "");
  const sign = z.enum(["add", "deduct"]).safeParse(form.get("difference_sign"));
  if (!parsed.success || !note.success || !sign.success) return { error: "คำขอนี้ไม่ถูกต้อง กรุณาเปิดหน้าใหม่" };
  let fee, meter, mortgage, appraisal, overLoan, overLoanTax, difference;
  try { fee = cents(form.get("transfer_fee")); meter = cents(form.get("meter")); mortgage = cents(form.get("mortgage_fee")); appraisal = cents(form.get("appraisal"));
    overLoan = cents(form.get("over_loan")); overLoanTax = cents(form.get("over_loan_tax")); difference = cents(form.get("difference")); } catch { return moneyError; }
  return salesMutation(session, "sales_set_transfer_amount", { p_case_id: parsed.data.id, p_version: parsed.data.version,
    p_transfer_fee_cents: fee, p_meter_cents: meter, p_mortgage_fee_cents: mortgage, p_appraisal_cents: appraisal,
    p_over_loan_cents: overLoan, p_over_loan_tax_cents: overLoanTax,
    p_freebies_difference_cents: sign.data === "deduct" && difference !== "0" ? `-${difference}` : difference,
    p_note: note.data, p_request_id: parsed.data.requestId }, "case");
}
