"use server";

import { z } from "zod";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";
import { billingNoteTaken } from "@/lib/errors/error-map";
import { agreementFormInput } from "@/lib/sales/agreement-inputs";
import { billingNoteInputSchema, nextBillingNoteSchema } from "@/lib/sales/billing-note";
import { salesMutation } from "@/lib/sales/mutations";
import { requireStaff } from "@/lib/supabase/staff";

const identity = z.object({ id: z.uuid(), version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER), requestId: z.uuid() });
const invalid = { error: "กรุณาตรวจสอบข้อมูลในแบบฟอร์ม" };
/** `next` comes with a number that is already used: the one to use instead, read again after the refusal. */
export type BillingNoteState = ActionState & { next?: number };

export async function issueBillingNote(context: unknown, _state: ActionState, form: FormData): Promise<BillingNoteState> {
  const session = await requireStaff(true);
  const parsed = identity.safeParse(context), input = billingNoteInputSchema.safeParse(agreementFormInput(form.get("billing_note")));
  if (!parsed.success || !input.success || form.get("confirmed") !== "on") return invalid;
  const result = await salesMutation(session, "sales_issue_billing_note", { p_case_id: parsed.data.id, p_version: parsed.data.version,
    p_input: input.data, p_request_id: parsed.data.requestId }, "billing-notes");
  if (result.error !== billingNoteTaken) return result;
  const read = await session.supabase.rpc("sales_next_billing_note", { p_case_id: parsed.data.id });
  const next = nextBillingNoteSchema.safeParse(read.data);
  return { error: `เลข ${input.data.number} มีในระบบแล้ว ใบนี้ยังไม่ถูกออก`, field: "note-sequence", next: next.data?.next ?? undefined };
}

export async function cancelBillingNote(context: unknown, _state: ActionState, form: FormData): Promise<ActionState> {
  const session = await requireStaff(true);
  const parsed = identity.safeParse(context), reason = z.string().trim().min(1).max(1000).safeParse(form.get("reason"));
  if (!parsed.success || !reason.success || form.get("confirmed") !== "on") return invalid;
  return salesMutation(session, "sales_cancel_billing_note", { p_document_id: parsed.data.id, p_version: parsed.data.version,
    p_reason: reason.data, p_request_id: parsed.data.requestId }, "billing-notes");
}
