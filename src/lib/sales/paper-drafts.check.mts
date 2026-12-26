import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";

// The totals shown while a booking summary or a transfer-day summary is typed must be the ones the database saves (ADR 0096).
function load(name: string): Record<string, unknown> {
  const exports: Record<string, unknown> = {};
  runInNewContext(ts.transpileModule(readFileSync(new URL(`${name}.ts`, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, { exports, require: load, BigInt }, { timeout: 1000 });
  return exports;
}
const { readTerms } = load("./booking-terms") as typeof import("./booking-terms");
const { readSettlement, suggestedOverLoan } = load("./settlement-draft") as typeof import("./settlement-draft");

const { oneLineAddress } = load("./one-line-address") as typeof import("./one-line-address");

assert.equal(oneLineAddress({ house_no: "99/1", moo: "4", soi: "", road: "สระบุรี-หล่มสัก", subdistrict: "สะเดียง", district: "เมือง", province: "เพชรบูรณ์" }), "99/1 หมู่ 4 ถนนสระบุรี-หล่มสัก ตำบลสะเดียง อำเภอเมือง จังหวัดเพชรบูรณ์");
assert.equal(oneLineAddress({ house_no: "5", moo: "-", soi: "ซ.อารีย์ 1", subdistrict: "พญาไท", district: "เขตพญาไท", province: "กรุงเทพมหานคร" }), "5 ซ.อารีย์ 1 แขวงพญาไท เขตพญาไท กรุงเทพมหานคร");
assert.equal(oneLineAddress({}), "");

const terms = { payment_method: "cash", mortgage: "", booking: "10000", booking_date: "", contract: "90000", contract_date: "", down: "300000", down_count: "3", down_date: "" };
const read = (change: object, total = "190000000") => readTerms({ ...terms, ...change }, total);
assert.equal(read({}).balanceCents, "150000000");
assert.equal(read({}).problem, null);
assert.equal(read({ mortgage: "5" }).cents.mortgage, "0", "a cash sale has no loan, even when one was typed before");
for (const [change, field] of [[{ payment_method: "" }, "payment_method"], [{ booking: "" }, "booking"], [{ booking: "1.234" }, "booking"], [{ contract: "x" }, "contract"], [{ payment_method: "loan", mortgage: "x" }, "mortgage"],
  [{ down_count: "" }, "down_count"], [{ down_count: "100" }, "down_count"], [{ down: "" }, "down"], [{ down: "2000000" }, "down"], [{ down: "", down_count: "", contract: "1900000" }, "contract"]] as const)
  assert.equal(read(change).problem?.field, field, JSON.stringify(change));
assert.equal(read({ down: "2000000" }).balanceCents, "0", "no negative balance on the paper");
assert.equal(read({ contract: "1590000" }).problem, null, "nothing has to be left for the transfer day");

const blank = { transfer_fee: "", meter: "", mortgage_fee: "", appraisal: "", over_loan: "", over_loan_tax: null, difference: "", difference_sign: "add" as const, note: "" };
const base = { price: "190000000", outstanding: "189000000", deductible: "179000000" };
const settle = (change: object) => readSettlement({ ...blank, ...change }, base);
assert.equal(settle({ over_loan: "240000", transfer_fee: "20000", meter: "15000" }).total, "193532000", "the figure the transfer-day check prints");
assert.equal(settle({ over_loan: "240000", over_loan_tax: "10000" }).cents.over_loan_tax, "1000000", "a typed tax stays");
assert.deepEqual([settle({ difference: "5000", difference_sign: "deduct" })].map(item => [item.price, item.outstanding, item.total])[0].join(), "189500000,188500000,188500000");
assert.equal(settle({ difference: "1790000", difference_sign: "deduct" }).problem, null);
assert.equal(settle({ difference: "1790000.01", difference_sign: "deduct" }).problem?.field, "difference");
assert.equal(settle({ meter: "-1" }).problem?.field, "meter");
assert.deepEqual([suggestedOverLoan("200000000", "190000000"), suggestedOverLoan("190000000", "190000000"), suggestedOverLoan(null, "190000000")].join(), "10000000,0,0");
console.log("PASS: the paper drafts add up like the saved summaries");
