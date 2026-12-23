"use server";

import { z } from "zod";
import { requireStaff } from "@/lib/supabase/staff";
import { salesMutation } from "@/lib/sales/mutations";
import { parseMoney } from "@/lib/sales/money";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";

const identity = z.object({ id: z.uuid(), version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER), requestId: z.uuid() });
const agreement = z.object({ reason: z.string().trim().min(1).max(1000), text: z.string().trim().min(1).max(100000), proof: z.string().min(1).max(200) });

export async function changeReservedUnit(context: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStaff(true);
  const parsed = identity.safeParse(context);
  const fields = z.object({ unit: z.uuid(), price: z.string(), reason: z.string().trim().min(1).max(1000), proof: z.string().min(1).max(200) }).safeParse({
    unit: form.get("unit"), price: form.get("price") ?? "", reason: form.get("reason"), proof: form.get("proof_path"),
  });
  if (!parsed.success || !fields.success || form.get("confirmed") !== "on") return { error: "กรอกข้อตกลงและแนบหลักฐานก่อนเปลี่ยนแปลง" };
  if (form.has("signed_agreement")) {
    const agreement = z.string().trim().min(1).max(100000).safeParse(form.get("signed_agreement"));
    if (!agreement.success) return { error: "กรอกข้อความข้อตกลงแก้ไขที่ลงนามแล้ว" };
    return salesMutation(session, "sales_change_signed_plot", {
      p_case_id: parsed.data.id, p_version: parsed.data.version, p_request_id: parsed.data.requestId,
      p_unit_id: fields.data.unit, p_reason: fields.data.reason, p_evidence_path: fields.data.proof, p_agreement_text: agreement.data,
    }, "case");
  }
  let price: string;
  try { price = parseMoney(fields.data.price); } catch { return { error: "ตรวจสอบราคาสุทธิใหม่" }; }
  return salesMutation(session, "sales_change_reserved_unit", {
    p_case_id: parsed.data.id, p_version: parsed.data.version, p_request_id: parsed.data.requestId,
    p_unit_id: fields.data.unit, p_price_cents: price, p_reason: fields.data.reason, p_evidence_path: fields.data.proof,
  }, form.has("stay") ? "stay" : "case");
}

export async function saveBookingSummary(context: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStaff(true);
  const parsed = identity.safeParse(context);
  const date = z.union([z.iso.date(), z.literal("")]);
  const terms = z.object({ payment_method: z.enum(["cash", "loan"]), conditions: z.string().max(5000), freebies: z.string().max(5000),
    booking_date: date, contract_date: date, down_date: date, down_count: z.union([z.literal(""), z.string().regex(/^[1-9][0-9]?$/)]) }).safeParse({
    payment_method: form.get("payment_method"), conditions: form.get("conditions"), freebies: form.get("freebies"),
    booking_date: form.get("booking_date") ?? "", contract_date: form.get("contract_date") ?? "", down_date: form.get("down_date") ?? "",
    down_count: form.get("down_count") ?? "",
  });
  if (!parsed.success || !terms.success) return { error: "ตรวจสอบรายละเอียดสรุปการจอง" };
  let amounts;
  let mortgage: string | null;
  try {
    const rawMortgage = terms.data.payment_method === "loan" ? z.string().parse(form.get("mortgage") ?? "").trim() : "";
    mortgage = rawMortgage ? parseMoney(rawMortgage) : null;
    amounts = Object.fromEntries(["booking", "contract", "down"].map(key => {
      const raw = z.string().parse(form.get(key)).trim();
      return [`${key}_cents`, raw ? parseMoney(raw) : null];
    }));
  } catch { return { error: "กรอกยอดเป็นบาท ทศนิยมไม่เกินสองตำแหน่ง" }; }
  // Without a count the down payment cannot be spread, and the sale contract cannot be printed.
  if (amounts.down_cents && BigInt(amounts.down_cents) > BigInt(0) && !terms.data.down_count) return { error: "กรอกจำนวนงวดดาวน์ ให้ตรงกับยอดดาวน์รวม", field: "down_count" };
  if (!amounts.booking_cents || BigInt(amounts.booking_cents) <= BigInt(0)) return { error: "กรอกยอดจองมากกว่า 0 บาท" };
  return salesMutation(session, "sales_save_booking_summary", {
    p_case_id: parsed.data.id, p_version: parsed.data.version, p_request_id: parsed.data.requestId,
    p_input: { ...terms.data, ...amounts, mortgage_cents: mortgage },
  }, form.has("stay") ? "stay" : "case");
}

export async function confirmReservation(context: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStaff(true);
  const parsed = identity.extend({ summaryId: z.uuid() }).safeParse(context);
  if (!parsed.success || ["has_id_card", "has_house_registration", "confirmed"].some(key => form.get(key) !== "on")) return { error: "ติ๊กยืนยันให้ครบทุกข้อก่อนทำสัญญาจอง" };
  return salesMutation(session, "sales_confirm_reservation", {
    p_case_id: parsed.data.id, p_version: parsed.data.version, p_request_id: parsed.data.requestId,
    p_summary_id: parsed.data.summaryId, p_has_id_card: true, p_has_house_registration: true,
  }, form.has("stay") ? "stay" : "case");
}

export async function saveReservation(mode: "release", context: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStaff(true);
  const parsed = identity.safeParse(context);
  if (!parsed.success || form.get("confirmed") !== "on") return { error: "กรุณายืนยันการทำรายการ" };
  const params = { p_case_id: parsed.data.id, p_version: parsed.data.version, p_request_id: parsed.data.requestId };
  const reason = z.string().trim().min(1).max(1000).safeParse(form.get("reason"));
  if (mode !== "release" || !reason.success) return { error: "กรุณาระบุเหตุผลที่ปล่อยแปลง" };
  return salesMutation(session, "sales_release_reservation", { ...params, p_reason: reason.data }, "case");
}

export async function saveAdjustment(mode: "amend" | "close", context: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStaff(true);
  const parsed = identity.safeParse(context);
  // ADR 0087: the Taraville cancel form has no agreement text; the refund choice and reason make it.
  const choice = z.enum(["none", "all", "amount"]).nullable().safeParse(form.get("refund_choice"));
  if (!choice.success) return { error: "เลือกการคืนเงินก่อนบันทึก" };
  const choiceText = { none: "ไม่คืนเงิน", all: "คืนเงินทั้งหมด", amount: "คืนเงินบางส่วน" };
  const text = choice.data ? `ยกเลิกการจอง/สัญญา · ${choiceText[choice.data]} · เหตุผล: ${String(form.get("reason") ?? "").trim()}` : form.get("agreement");
  const fields = agreement.safeParse({ reason: form.get("reason"), text, proof: form.get("proof_path") });
  if (!parsed.success || !fields.success || form.get("confirmed") !== "on") return { error: "กรอกข้อตกลง แนบหลักฐาน และยืนยันก่อนบันทึก" };
  const common = { p_case_id: parsed.data.id, p_version: parsed.data.version, p_request_id: parsed.data.requestId,
    p_reason: fields.data.reason, p_agreement_text: fields.data.text, p_evidence_path: fields.data.proof };
  if (mode === "close") {
    if (choice.data === "none" || choice.data === "all") return salesMutation(session, "sales_close_case",
      { ...common, p_retained_cents: "0", p_refund: choice.data === "all" }, "case");
    const retained = z.string().safeParse(form.get("retained"));
    let amount: string;
    try { amount = parseMoney(retained.success ? retained.data : ""); }
    catch { return { error: "กรอกยอดที่บริษัทมีสิทธิ์ได้รับตามข้อตกลงเป็นบาท" }; }
    return salesMutation(session, "sales_close_case", { ...common, p_retained_cents: amount }, "case");
  }
  if (mode !== "amend") return { error: "รายการไม่ถูกต้อง" };
  const rows = z.uuid().array().min(1).max(101).safeParse(form.getAll("instalment_id"));
  if (!rows.success) return { error: "ตรวจสอบรายการงวดชำระ" };
  let amounts;
  try {
    amounts = rows.data.map(id => ({
      id,
      gross_cents: parseMoney(z.string().parse(form.get(`gross_${id}`))),
      credit_cents: parseMoney(z.string().parse(form.get(`credit_${id}`))),
    }));
  } catch { return { error: "กรอกยอดงวดและเครดิตเป็นบาท ทศนิยมไม่เกิน 2 ตำแหน่ง" }; }
  return salesMutation(session, "sales_amend_contract", { ...common, p_rows: amounts, p_work_changed: form.get("work_changed") === "on" }, "case");
}
