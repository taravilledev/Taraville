"use server";

import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { withSuccessFeedback } from "@/lib/action-feedback";
import { requireStaff } from "@/lib/supabase/staff";
import { dialablePhone, PHONE_HINT } from "@/lib/walkin/phone";
import { leadSchema } from "@/lib/walkin/models";
import { contactSchema, mutationError } from "@/lib/walkin/validation";
import { STALE_ENQUIRY_CODES } from "@/lib/walkin/enquiry";
import type { ActionState } from "../action-form";

const PATH = "/walkin/enquiries";
const versioned = z.object({ id: z.uuid(), version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER) });
type RpcError = { code?: string; message?: string } | null;
export type RowResult = { error?: string };

// Every row action: validate, call the RPC (which owns the rules), and re-render the list whatever happened,
// so a row that changed under the user shows its new state next to the Thai message.
async function run(input: { id: string; version: number }, call: (supabase: Awaited<ReturnType<typeof requireStaff>>["supabase"]) => PromiseLike<{ error: RpcError }>): Promise<RowResult> {
  const { supabase } = await requireStaff(true);
  if (!versioned.safeParse(input).success) return { error: "ข้อมูลไม่ถูกต้อง กรุณาเปิดหน้านี้ใหม่" };
  let error: RpcError;
  try { ({ error } = await call(supabase)); } catch { return { error: mutationError() }; }
  if (!error || STALE_ENQUIRY_CODES.includes(error.message ?? "")) revalidatePath(PATH);
  return error ? { error: mutationError(error.code, error.message) } : {};
}

export async function claimEnquiry(id: string, version: number): Promise<RowResult> {
  return run({ id, version }, supabase => supabase.rpc("web_enquiry_claim", { p_id: id, p_expected_version: version }));
}

export async function deleteEnquiry(id: string, version: number): Promise<RowResult> {
  return run({ id, version }, supabase => supabase.rpc("web_enquiry_delete", { p_id: id, p_expected_version: version }));
}

export async function closeEnquiryAsDuplicate(id: string, version: number, leadId: string): Promise<RowResult> {
  if (!z.uuid().safeParse(leadId).success) return { error: mutationError("22023", "invalid_lead") };
  return run({ id, version }, supabase => supabase.rpc("web_enquiry_close_duplicate", { p_id: id, p_expected_version: version, p_lead_id: leadId }));
}

export async function reassignEnquiry(id: string, version: number, staffId: string): Promise<RowResult> {
  if (!z.uuid().safeParse(staffId).success) return { error: "กรุณาเลือกผู้รับเรื่อง" };
  return run({ id, version }, supabase => supabase.rpc("web_enquiry_reassign", { p_id: id, p_expected_version: version, p_staff: staffId }));
}

/** Convert into a Lead. A non-executive owns the Lead themselves; an executive picks the owner. The RPC checks both again. */
export async function convertEnquiry(context: { id: string; version: number; requestId: string }, _state: ActionState, form: FormData): Promise<ActionState> {
  const { supabase, staff } = await requireStaff(true);
  const parsed = versioned.extend({ requestId: z.uuid() }).safeParse(context);
  if (!parsed.success) return { error: "แบบฟอร์มหมดอายุหรือไม่ถูกต้อง กรุณาปิดแล้วเปิดใหม่" };
  const phone = form.get("phone");
  if (typeof phone !== "string" || !dialablePhone(phone)) return { error: PHONE_HINT, field: "phone" };
  const owner = staff.role === "executive" ? z.uuid().safeParse(form.get("owner_id")) : { success: true as const, data: staff.id };
  if (!owner.success) return { error: "กรุณาเลือกผู้ดูแล", field: "owner_id" };
  const contact = contactSchema.safeParse(Object.fromEntries(
    ["name_title", "first_name", "last_name", "phone", "line_id"].map(key => [key, form.get(key) ?? ""])));
  if (!contact.success) return { error: "กรุณากรอกชื่อผู้สนใจ", field: "first_name" };
  let result;
  try {
    result = await supabase.rpc("web_enquiry_convert", {
      p_id: parsed.data.id, p_expected_version: parsed.data.version, p_contact: contact.data, p_owner: owner.data, p_request_id: parsed.data.requestId,
    }).single();
  } catch { return { error: mutationError() }; }
  if (result.error) return { error: mutationError(result.error.code, result.error.message) };
  const lead = leadSchema.safeParse(result.data);
  if (!lead.success) return { error: "ได้รับผลบันทึกไม่ครบ กรุณาตรวจรายการก่อนส่งซ้ำ" };
  revalidatePath(PATH);
  revalidatePath("/dashboard");
  revalidatePath("/leads");
  redirect(withSuccessFeedback(`/leads/${lead.data.id}?saved=1`, "lead_created"));
}
