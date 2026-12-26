import assert from "node:assert/strict";
// @ts-expect-error node runs this file directly and needs the .ts extension
import { lacksCostInfo, paidCents } from "./site-rows.ts";

assert.equal(paidCents("182130000", "12600000"), "169530000");
assert.equal(paidCents("9007199254740993", "1"), "9007199254740992");

const site = { status: "active", cost_kind: null, cost_company: null } as const;
assert.equal(lacksCostInfo(site), true);
assert.equal(lacksCostInfo({ ...site, cost_kind: "development" }), true);
assert.equal(lacksCostInfo({ ...site, cost_kind: "customer_house" }), false);
assert.equal(lacksCostInfo({ ...site, status: "cancelled" }), false);
console.log("site rows ok");
