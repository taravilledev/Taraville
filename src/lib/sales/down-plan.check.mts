import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const exports: Record<string, unknown> = {};
runInNewContext(ts.transpileModule(readFileSync(new URL("./down-plan.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, { exports }, { timeout: 1000 });
const { downFollowUp, downPlan, earlierUnpaid, houseOnTransferDay, houseOutstanding, spreadDown } = exports as typeof import("./down-plan");

const row = (position: number, label: string, gross: number, patch: Record<string, unknown> = {}) => ({ id: `row-${position}`, contract_id: "c", position, label, charge_kind: "house",
  gross_cents: String(gross), credit_cents: "0", net_cents: String(gross), is_active: true, merged_cents: null, plan_date: null, balance: null, ...patch }) as never;
const billed = (net: number, outstanding: number) => ({ balance: { net_cents: String(net), allocated_cents: String(net - outstanding), outstanding_cents: String(outstanding), is_active: true } });

const open = [row(0, "เงินจอง", 500, { credit_cents: "500", net_cents: "0" }), row(1, "วันทำสัญญา", 1000, billed(1000, 0)),
  row(2, "เงินดาวน์งวด 1", 500, { ...billed(500, 0), plan_date: "2026-10-31" }), row(3, "เงินดาวน์งวด 2", 500, { ...billed(500, 300), plan_date: "2026-11-30" }),
  row(4, "เงินดาวน์งวด 3", 500, { plan_date: "2026-12-31" }), row(5, "ยอดคงเหลือ", 7000), row(6, "ค่าโอนกรรมสิทธิ์", 90, { charge_kind: "transfer" })];
const plan = downPlan(open, "2026-12-22")!;
assert.equal([plan.full, plan.paid, plan.outstanding, plan.late, plan.merged].join(), "1500,700,800,300,0");
assert.deepEqual([plan.unpaidCount, plan.lateCount, plan.isClosed], [2, 1, false]);
assert.equal(houseOutstanding(open).toString(), "7800"); // the transfer fee is not house money

const closed = [row(2, "เงินดาวน์งวด 1", 500, billed(500, 0)), row(3, "เงินดาวน์งวด 2", 200, { ...billed(200, 0), merged_cents: "300" }),
  row(4, "เงินดาวน์งวด 3", 500, { is_active: false, merged_cents: "500" }), row(5, "ยอดคงเหลือ", 7800)];
const after = downPlan(closed, "2027-06-01")!;
assert.equal([after.full, after.paid, after.outstanding, after.merged, after.isClosed, after.lateCount].join(), "1500,700,0,800,true,0");
assert.equal(houseOutstanding(closed).toString(), "7800");
// Contract-day money still owed is not part of the transfer day; neither are the charges.
const late = [row(1, "วันทำสัญญา", 1000), ...closed, row(6, "ค่าโอนกรรมสิทธิ์", 90, { charge_kind: "transfer" })];
assert.deepEqual([houseOutstanding(late).toString(), houseOnTransferDay(late).toString()], ["8800", "7800"]);
const earlier = earlierUnpaid([row(1, "วันทำสัญญา", 1000), ...open.slice(2)]);
assert.deepEqual([earlier.total.toString(), earlier.down.toString(), earlier.parts.map(part => `${part.label}:${part.amount}`).join()], ["1800", "800", "วันทำสัญญา:1000,เงินดาวน์ 2 งวด:800"]);
assert.equal(earlierUnpaid(closed).total.toString(), "0"); // moved into the transfer day: nothing to warn about
assert.equal(downPlan([row(5, "ยอดคงเหลือ", 7000)], "2026-12-22"), null);

// The panel lists three late instalments, sums the rest, and names the next one due.
const follow = (today: string) => { const f = downFollowUp(downPlan([1, 2, 3, 4, 5, 6].map(n => row(n, `เงินดาวน์งวด ${n}`, 500, { ...(n === 1 ? billed(500, 300) : {}), plan_date: `2027-0${n}-28` })), today)!.rows);
  return [f.late.map(item => item.number).join("+"), f.moreCount, f.more.toString(), f.next?.number ?? null]; };
assert.deepEqual(follow("2027-01-28"), ["", 0, "0", 1]); // due today is not late
assert.deepEqual(follow("2027-06-01"), ["1+2+3", 2, "1000", 6]);
assert.deepEqual(follow("2027-07-01"), ["1+2+3", 3, "1500", null]);
assert.deepEqual([downFollowUp(after.rows).late.length, downFollowUp(after.rows).next], [0, null]);

const unpaid = [{ number: 2, outstanding: "300" }, { number: 3, outstanding: "500" }];
assert.deepEqual({ ...spreadDown(unpaid, "300") }, { first: 2, last: 2, short: "0", over: "0" });
assert.deepEqual({ ...spreadDown(unpaid, "700") }, { first: 2, last: 3, short: "100", over: "0" });
assert.equal(spreadDown(unpaid, "900").over, "100");
console.log("PASS: down-payment plan totals and spreading");
