import { z } from "zod";
import { customerSnapshotSchema } from "@/lib/sales/models";
import { requireStaff } from "@/lib/supabase/staff";
import { summaryPayloadSchema } from "./booking-summary-paper";
import { propertySchema } from "./contract-parts";

// What the booking summary and the reservation contract say now, before they are issued (ADR 0096). `facts` is the part of a summary nobody
// types on it; `summary` is the last one saved, with today's facts once it is out of date; `needs` is what to redo before reserving.
const factsSchema = summaryPayloadSchema.pick({ development: true, plot: true, details: true, house: true, list_cents: true, promotion_cents: true, discount_cents: true, total_cents: true });
const bookingDraftSchema = z.object({ document_date: z.iso.date(), facts: factsSchema, summary: summaryPayloadSchema.nullable(), summary_id: z.uuid().nullable(),
  needs: z.literal("summary").nullable(), property: propertySchema.nullable(), customer_snapshot: customerSnapshotSchema,
  issuer: z.object({ legal_name: z.string(), address: z.string(), tax_id: z.string(), signer_name: z.string() }) });
export type SummaryFacts = z.infer<typeof factsSchema>;

export async function loadBookingDraft(caseId: string) {
  const { supabase } = await requireStaff();
  const result = await supabase.rpc("sales_booking_contract_preview", { p_case_id: caseId });
  if (result.error) throw new Error("โหลดข้อมูลการจองไม่ได้ กรุณาลองใหม่");
  return bookingDraftSchema.parse(result.data);
}
