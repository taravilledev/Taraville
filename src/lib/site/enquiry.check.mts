import assert from "node:assert/strict";
import { createHash } from "node:crypto";

const { enquirySchema, isHoneypotFilled, clientIp, ipHash, mapRpcResponse, readValues } = await import(new URL("./enquiry.ts", import.meta.url).href) as typeof import("./enquiry");

const id = "123e4567-e89b-42d3-a456-426614174000";
const ok = { name: "สมชาย", phone: "081-234-5678", line_id: "", model_code: "", message: "", followup: "on", request_id: id, notice_version: "web-draft-2026-12-09.1" };
assert.equal(enquirySchema.safeParse(ok).success, true);
assert.equal(enquirySchema.safeParse({ ...ok, phone: "+66 81 234 5678" }).success, true);
assert.equal(enquirySchema.safeParse({ ...ok, phone: "12345" }).success, false);
assert.equal(enquirySchema.safeParse({ ...ok, phone: "abc" }).success, false);
assert.equal(enquirySchema.safeParse({ ...ok, name: "   " }).success, false);
assert.equal(enquirySchema.safeParse({ ...ok, name: "ก".repeat(200) }).success, true);
assert.equal(enquirySchema.safeParse({ ...ok, name: "ก".repeat(201) }).success, false);
assert.equal(enquirySchema.safeParse({ ...ok, line_id: "a".repeat(101) }).success, false);
assert.equal(enquirySchema.safeParse({ ...ok, message: "ก".repeat(500) }).success, true);
assert.equal(enquirySchema.safeParse({ ...ok, message: "ก".repeat(501) }).success, false);
assert.equal(enquirySchema.safeParse({ ...ok, followup: undefined }).success, false);
assert.equal(enquirySchema.safeParse({ ...ok, request_id: "nope" }).success, false);
assert.equal(enquirySchema.safeParse({ ...ok, notice_version: "" }).success, false);
// the form has no model_code input without ?model=, and line/message may be missing too
const bare = { name: ok.name, phone: ok.phone, followup: ok.followup, request_id: ok.request_id, notice_version: ok.notice_version };
const parsedBare = enquirySchema.safeParse(bare);
assert.equal(parsedBare.success, true);
assert.deepEqual(parsedBare.success && [parsedBare.data.model_code, parsedBare.data.line_id, parsedBare.data.message], ["", "", ""]);

const form = (entries: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(entries)) f.set(k, v); return f; };
assert.equal(isHoneypotFilled(form({ name: "x" })), false);
assert.equal(isHoneypotFilled(form({ website: "  " })), false);
assert.equal(isHoneypotFilled(form({ website: "http://spam" })), true);
assert.deepEqual(readValues(form({ name: "a", followup: "on" })), { name: "a", phone: "", line_id: "", model_code: "", message: "", followup: true });

const h = (o: Record<string, string>) => ({ get: (k: string) => o[k] ?? null });
assert.equal(clientIp(h({ "x-real-ip": "1.2.3.4", "x-forwarded-for": "9.9.9.9" })), "1.2.3.4");
assert.equal(clientIp(h({ "x-forwarded-for": "9.9.9.9, 8.8.8.8" })), "9.9.9.9");
assert.equal(clientIp(h({})), null);
assert.equal(ipHash("s", null), null);
assert.equal(ipHash("s", "1.2.3.4"), createHash("sha256").update("s:1.2.3.4").digest("hex"));
assert.notEqual(ipHash("s1", "1.2.3.4"), ipHash("s2", "1.2.3.4"));

const v = readValues(form({ name: "a" }));
assert.deepEqual(mapRpcResponse(200, { ok: true }, v), { status: "ok" });
assert.equal(mapRpcResponse(429, { message: "web_enquiry_rate_limited" }, v).status, "rate_limited");
const invalid = (message: string) => mapRpcResponse(400, { message }, v);
assert.deepEqual(Object.keys((invalid("invalid_contact") as { errors: object }).errors), ["phone"]);
assert.deepEqual(Object.keys((invalid("invalid_message") as { errors: object }).errors), ["message"]);
assert.deepEqual(Object.keys((invalid("invalid_model") as { errors: object }).errors), ["model_code"]);
for (const [status, body] of [[400, { message: "request_conflict" }], [400, null], [401, {}], [404, {}], [500, {}]] as const) {
  assert.equal(mapRpcResponse(status, body, v).status, "unavailable");
}
console.log("enquiry.check ok");
