import assert from "node:assert/strict";
// @ts-expect-error node runs this file directly and needs the .ts extension
import { billTab, destinations } from "./bill-list.ts";

assert.equal(billTab(undefined), "confirmed");
assert.equal(billTab("junk"), "confirmed");
assert.equal(billTab("all"), "all");
assert.equal(destinations({ warehouse_line_count: 2, project_codes: ["A", "B"] }, new Map([["A", "บ้าน"]])), "คลัง 2 รายการ · บ้าน · B");
assert.equal(destinations({ warehouse_line_count: 0, project_codes: [] }, new Map()), "-");
console.log("bill list ok");
