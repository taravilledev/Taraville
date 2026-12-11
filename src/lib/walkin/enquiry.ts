import { z } from "zod";

// What web_enquiry_list returns per row (private.web_enquiry_json). No ip_hash and no notice snapshot ever reach the browser.
export const enquirySchema = z.object({
  id: z.uuid(), brand: z.enum(["BAAN_KUNAPAP", "TARAVILLE"]), full_name: z.string(), phone: z.string(), line_id: z.string(),
  model_code: z.string(), message: z.string(), submitted_at: z.string(),
  status: z.enum(["new", "claimed", "converted", "duplicate"]),
  handler_id: z.uuid().nullable(), handler_name: z.string().nullable(), lead_id: z.uuid().nullable(),
  version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER), is_stale: z.boolean(),
  duplicate: z.object({ lead_id: z.uuid(), name: z.string(), brand: z.string(), owner_name: z.string() }).nullable(),
});
export type Enquiry = z.infer<typeof enquirySchema>;
export const enquiryListSchema = z.object({ new_count: z.number().int(), items: enquirySchema.array() });
// web_enquiry_for_lead: the enquiry a Lead came from, or null.
export const leadEnquirySchema = z.object({
  submitted_at: z.string(), model_code: z.string(), message: z.string(), status: z.enum(["converted", "duplicate"]),
}).nullable();

type Actor = { id: string; role: "sale" | "executive" };

/** Which buttons a row shows. A UI hint only: every web_enquiry_* RPC checks the same rules itself. */
export function enquiryAbilities(enquiry: Enquiry, actor: Actor) {
  const isOpen = enquiry.status === "new" || enquiry.status === "claimed";
  const isExecutive = actor.role === "executive";
  const canHandle = isOpen && (isExecutive || enquiry.handler_id === actor.id);
  return {
    canClaim: enquiry.status === "new",
    canReassign: isOpen && isExecutive,
    canCloseDuplicate: canHandle && enquiry.duplicate !== null,
    canDelete: canHandle,
    canConvert: canHandle,
  };
}

// The RPC codes that mean "the row is not what you saw": the page refreshes after them.
export const STALE_ENQUIRY_CODES = ["stale_enquiry", "already_claimed", "enquiry_closed", "enquiry_not_found"];

// Same format as the Lead page dates (Thai calendar, Bangkok time); a client component cannot import that helper because its file is server-only.
export const formatEnquiryTime = (value: string) => new Date(value).toLocaleString("th-TH", { timeZone: "Asia/Bangkok" });
