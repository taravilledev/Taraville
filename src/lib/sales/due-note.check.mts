import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const source = readFileSync(new URL("./due-note.ts", import.meta.url), "utf8");
const exports: Record<string, unknown> = {};
vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports });
const { dueNote } = exports as typeof import("./due-note");
const plain = (value: unknown) => value && { ...(value as object) };

const summary = { booking_cents: "100000", contract_cents: "200000", contract_date: "2027-01-05" };
assert.deepEqual(plain(dueNote({ status: "reserved", summary, bookingReceived: "40000", instalment: null })), { label: "เงินจอง", cents: "60000", date: null });
assert.deepEqual(plain(dueNote({ status: "reserved", summary, bookingReceived: "100000", instalment: null })),
  { label: "เงินวันทำสัญญา", cents: "200000", date: "2027-01-05" }, "booking paid: the contract-day money is next");
assert.equal(dueNote({ status: "reserved", summary: { booking_cents: "1", contract_cents: null }, bookingReceived: "1", instalment: null }), null);
assert.equal(dueNote({ status: "draft", summary: null, bookingReceived: "0", instalment: null }), null);
assert.deepEqual(plain(dueNote({ status: "contracted", summary, bookingReceived: "0", instalment: { label: "เงินดาวน์งวด 1", outstanding_cents: "500", due_date: "2027-02-05" } })),
  { label: "เงินดาวน์งวด 1", cents: "500", date: "2027-02-05" });
assert.equal(dueNote({ status: "contracted", summary, bookingReceived: "0", instalment: { label: "x", outstanding_cents: "0" } }), null);
assert.equal(dueNote({ status: "completed", summary, bookingReceived: "0", instalment: null }), null);
console.log("due-note.check: PASS");
