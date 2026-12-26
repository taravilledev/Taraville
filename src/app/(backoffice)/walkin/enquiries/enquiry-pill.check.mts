// Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON <this file>
import assert from "node:assert/strict";
// @ts-expect-error Node runs this check directly.
import { enquiryPill } from "./enquiry-pill.ts";

const fresh = { status: "new", is_stale: false, handler_name: null } as const;
assert.equal(enquiryPill(fresh, 0).text, "ใหม่วันนี้");
assert.equal(enquiryPill(fresh, 1).text, "ใหม่ เมื่อวาน");
assert.deepEqual(enquiryPill(fresh, 3), { tone: "progress", text: "รอ 3 วัน" });
assert.deepEqual(enquiryPill({ ...fresh, is_stale: true }, 2), { tone: "fix", text: "รอ 2 วัน" });
assert.deepEqual(enquiryPill({ status: "claimed", is_stale: true, handler_name: "ก" }, 5), { tone: "inactive", text: "ก รับแล้ว" });
assert.equal(enquiryPill({ ...fresh, status: "converted" }, 0).tone, "success");
assert.equal(enquiryPill({ ...fresh, status: "duplicate" }, 0).tone, "inactive");
