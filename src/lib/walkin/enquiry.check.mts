import assert from "node:assert/strict";
// @ts-expect-error Node runs this check directly.
import { enquiryAbilities, enquiryListSchema, leadEnquirySchema } from "./enquiry.ts";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const row = (over = {}) => ({
  id: id(1), brand: "BAAN_KUNAPAP", full_name: "ทดสอบ", phone: "0812345678", line_id: "", model_code: "", message: "",
  submitted_at: "2026-12-09T00:00:00Z", status: "new", handler_id: null, handler_name: null, lead_id: null, version: 1, is_stale: false,
  duplicate: null, ...over,
});
const me = { id: id(2), role: "sale" as const };
const exec = { id: id(3), role: "executive" as const };
const dup = { lead_id: id(9), name: "A B", brand: "BAAN_KUNAPAP", owner_name: "C" };
const parse = (over = {}) => enquiryListSchema.parse({ new_count: 1, items: [row(over)] }).items[0];

// A new enquiry: staff may only claim; an executive may also reassign, delete and convert (closing as duplicate needs the hint).
assert.deepEqual(enquiryAbilities(parse(), me), { canClaim: true, canReassign: false, canCloseDuplicate: false, canDelete: false, canConvert: false });
assert.deepEqual(enquiryAbilities(parse({ duplicate: dup }), exec), { canClaim: true, canReassign: true, canCloseDuplicate: true, canDelete: true, canConvert: true });
// Claimed by me: I handle it but cannot claim or reassign; claimed by someone else: nothing for a non-executive.
assert.deepEqual(enquiryAbilities(parse({ status: "claimed", handler_id: me.id, duplicate: dup }), me), { canClaim: false, canReassign: false, canCloseDuplicate: true, canDelete: true, canConvert: true });
assert.deepEqual(enquiryAbilities(parse({ status: "claimed", handler_id: id(7) }), me), { canClaim: false, canReassign: false, canCloseDuplicate: false, canDelete: false, canConvert: false });
// Closed rows offer nothing, not even to an executive.
assert.deepEqual(enquiryAbilities(parse({ status: "converted", lead_id: id(9) }), exec), { canClaim: false, canReassign: false, canCloseDuplicate: false, canDelete: false, canConvert: false });
// The payload shape the RPC returns.
assert.throws(() => enquiryListSchema.parse({ new_count: 1, items: [{ ...row(), version: 0 }] }));
assert.equal(leadEnquirySchema.parse(null), null);
assert.equal(leadEnquirySchema.parse({ submitted_at: "x", model_code: "", message: "m", status: "converted" })?.message, "m");
console.log("enquiry.check passed");
