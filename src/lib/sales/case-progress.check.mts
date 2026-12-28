import assert from "node:assert/strict";
// @ts-expect-error node runs this file directly and needs the .ts extension
import { closedStage, moneySummary, nextStep, projectProgress, projectSteps, type NextStepInput } from "./case-progress.ts";

const all = Object.fromEntries(["financial.prepare", "financial.confirm", "receipt.issue", "contract.sign", "contract.cancel", "billing.issue",
  "acceptance.record", "refund.request", "refund.approve", "refund.pay"].map(key => [key, true]));
const base: NextStepInput = { brand: "TARAVILLE", status: "draft", can: all, hasNetPrice: true, hasSummary: false, hasBookingContract: false, isPlotTaken: false, isHouseFinished: true, hasSettlement: false, isBookingPaid: false, isBookingDue: true,
  hasDesignPlan: false, pendingPayments: 0, refundsToAct: 0, plotHeld: false, isSettled: false, hasHandover: false, canComplete: false,
  quotations: { offered: 0, accepted: 0 }, contract: "none", instalment: null };
const at = (patch: Partial<NextStepInput>) => nextStep({ ...base, ...patch });

assert.equal(at({ hasNetPrice: false })?.anchor, "edit");
// ADR 0087: summary with a booking amount -> reservation contract -> booking money -> sale contract.
assert.equal(at({})?.task, "booking-summary");
assert.equal(at({ hasSummary: true, isBookingDue: false })?.task, "booking-summary", "a reservation contract needs a booking amount");
assert.equal(at({ hasSummary: true })?.kind, "reserve");
assert.equal(at({ hasSummary: true, isPlotTaken: true })?.task, "close", "a taken plot cannot be reserved");
assert.equal(at({ status: "reserved", hasSummary: true })?.task, "reserve", "an out-of-date contract is replaced first");
assert.equal(at({ status: "reserved", hasSummary: true, isBookingPaid: true })?.task, "reserve", "even when the money is already in");
assert.equal(at({ status: "reserved" })?.tab, "summary");
assert.equal(at({ status: "reserved", hasSummary: true, hasBookingContract: true })?.tab, "booking");
assert.equal(at({ status: "reserved", hasSummary: true, hasBookingContract: true, isBookingPaid: true })?.title, "ให้ลูกค้าเซ็นสัญญาจะซื้อจะขาย");
assert.equal(at({ pendingPayments: 2, status: "reserved" })?.anchor, "pending", "pending money outranks the stage step");
assert.equal(at({ pendingPayments: 1, can: { ...all, "financial.confirm": false } })?.allowed, false);
assert.equal(at({ status: "cancelled", plotHeld: true })?.anchor, "release");
assert.equal(at({ status: "cancelled" }), null);
// ADR 0076, 0097: a paid-up case first needs its handover recorded, then waits for an executive to close it.
const paid = { status: "contracted" as const, isSettled: true };
assert.equal(at({ ...paid })?.task, "record-handover");
assert.equal(at({ ...paid })?.tab, "transfer");
assert.equal(at({ ...paid, can: { ...all, "contract.sign": false } })?.allowed, false, "recording the dates needs contract.sign");
assert.equal(at({ ...paid, hasHandover: true, canComplete: true })?.task, "complete-case");
assert.equal(at({ ...paid, hasHandover: true, canComplete: true })?.title, "ปิดโครงการ");
assert.deepEqual([at({ ...paid, hasHandover: true })?.title, at({ ...paid, hasHandover: true })?.kind], ["รอผู้บริหารปิดโครงการ", "done"]);
assert.equal(at({ ...paid, canComplete: true })?.task, "record-handover", "an executive still needs the handover date first");
const paidBkp = { ...paid, brand: "BAAN_KUNAPAP" as const, isHouseFinished: false }; // BKP has no plot to mark finished
assert.deepEqual([at({ ...paidBkp, canComplete: true })?.task, at(paidBkp)?.title, at(paidBkp)?.tab], ["record-handover", "บันทึกวันส่งมอบบ้าน", "handover"]);
assert.equal(at({ ...paidBkp, can: { ...all, "contract.sign": false } })?.allowed, false);
assert.equal(at({ ...paidBkp, hasHandover: true, canComplete: true })?.task, "complete-case");
assert.equal(at({ ...paidBkp, hasHandover: true })?.title, "รอผู้บริหารปิดโครงการ");
for (const brand of ["TARAVILLE", "BAAN_KUNAPAP"] as const) assert.deepEqual([at({ brand, status: "completed" })?.title, at({ brand, status: "completed" })?.kind], ["ปิดโครงการแล้ว", "done"]);
const row = { label: "งวดงาน 1", needsAcceptance: true, accepted: false, hasInvoice: false, outstanding: true, isCreditCovered: false };
assert.match(at({ status: "contracted", instalment: row })?.title ?? "", /^ตรวจรับงาน/);
assert.match(at({ status: "contracted", brand: "BAAN_KUNAPAP", instalment: { ...row, accepted: true } })?.title ?? "", /^ออกใบแจ้งชำระ/);
assert.equal(at({ status: "contracted", instalment: { ...row, accepted: true } })?.task, "prepare-instalment", "ADR 0091: Taraville receives without an invoice");
assert.match(at({ status: "contracted", instalment: { ...row, accepted: true, isCreditCovered: true } })?.title ?? "", /^บันทึกงวดที่ชำระครบด้วยเครดิตเดิม/);
assert.match(at({ status: "contracted", instalment: { ...row, accepted: true, hasInvoice: true } })?.title ?? "", /^รับชำระ/);
const bkp = { brand: "BAAN_KUNAPAP" as const };
assert.equal(at({ ...bkp })?.anchor, "design");
assert.equal(at({ ...bkp, hasDesignPlan: true })?.title, "จัดทำใบเสนอราคา");
assert.equal(at({ ...bkp, hasDesignPlan: true, hasNetPrice: false })?.task, "issue-quotation", "quotation captures its own price");
assert.equal(at({ ...bkp, hasNetPrice: false })?.anchor, "design", "design plan does not need a price");
assert.match(at({ ...bkp, hasDesignPlan: true, quotations: { offered: 1, accepted: 0 } })?.title ?? "", /ยอมรับ/);
assert.match(at({ ...bkp, quotations: { offered: 0, accepted: 1 } })?.title ?? "", /เตรียมสัญญา/);
assert.equal(at({ ...bkp, contract: "awaiting", quotations: { offered: 0, accepted: 1 } })?.title, "บันทึกลงนามสัญญา");

assert.equal(at({ ...bkp, contract: "draft", contractId: "draft-id" })?.task, "lock-contract");
const progressAt = (patch: Partial<NextStepInput>) => projectProgress({ ...base, ...patch });
assert.equal(progressAt({ status: "cancelled" }), null);
const closedAt = (patch: Partial<NextStepInput>) => closedStage({ ...base, status: "cancelled", ...patch });
assert.equal(closedStage({ ...base, status: "contracted" }), null, "a running project has not stopped");
for (const [patch, stage] of [
  [{}, 1], [{ hasSummary: true }, 2], [{ hasSummary: true, hasBookingContract: true, isBookingPaid: true }, 3], [{ contract: "signed" }, 4],
  [{ ...bkp }, 1], [{ ...bkp, quotations: { offered: 0, accepted: 1 } }, 3], [{ ...bkp, contract: "signed", quotations: { offered: 0, accepted: 1 } }, 4],
] satisfies [Partial<NextStepInput>, number][]) assert.equal(closedAt(patch), stage, `closed: ${JSON.stringify(patch)}`);
for (const [patch, current] of [
  [{ ...bkp }, 1], [{ ...bkp, hasDesignPlan: true }, 1], [{ ...bkp, quotations: { offered: 1, accepted: 0 } }, 2],
  [{ ...bkp, hasDesignPlan: true, design: { canCollect: true, feesPaid: true, hasQuotation: false, instalments: [] } }, 2],
  [{ ...bkp, hasDesignPlan: true, design: { canCollect: true, feesPaid: false, hasQuotation: true, instalments: [] } }, 2],
  [{ ...bkp, contract: "awaiting" }, 3], [{ ...bkp, quotations: { offered: 0, accepted: 1 } }, 3],
  [{ ...bkp, status: "contracted" }, 4],
  [{}, 1], [{ hasSummary: true }, 2], [{ status: "reserved" }, 1], [{ status: "reserved", hasSummary: true }, 2], [{ status: "reserved", hasSummary: true, hasBookingContract: true }, 2], [{ status: "reserved", hasSummary: true, hasBookingContract: true, isBookingPaid: true }, 3], [{ status: "contracted" }, 4],
] satisfies [Partial<NextStepInput>, number][]) {
  const progress = progressAt(patch);
  assert.equal(progress?.steps.length, 6, "Both brands have six stable milestones (ADR 0076, 0097)");
  assert.equal(progress?.current, current, JSON.stringify(patch));
  assert.equal(progress?.complete, false, "A current milestone does not mean the Project is complete");
  assert.equal(progressAt({ ...patch, pendingPayments: 2, refundsToAct: 1 })?.current, current, "Transient money/refund tasks must not move lifecycle progress");
}

const pay = (amount: string, refunded = "0") => ({ amount_cents: amount, totals: { refunded_cents: refunded } });
assert.deepEqual(moneySummary({ net: "1000", payments: [pay("300", "100")], instalments: [] }), { net: "1000", received: "200", outstanding: "800" });
assert.deepEqual(moneySummary({ net: null, payments: [pay("300")], instalments: [] }), { net: null, received: "300", outstanding: null });
assert.equal(moneySummary({ net: "1", payments: [pay("5")], instalments: [] }).outstanding, "0");
assert.equal(moneySummary({ net: "9900000", payments: [pay("999900")], instalments: [], closeout: { remaining_cents: "0" } }).outstanding, "0", "Closed work uses the closeout balance, not the old contract price");
assert.equal(moneySummary({ net: "999", payments: [], instalments: [
  { is_active: true, net_cents: "100", balance: { outstanding_cents: "40" } }, { is_active: true, net_cents: "60", balance: null },
  { is_active: false, net_cents: "9", balance: null }] }).outstanding, "100");
// ADR 0058: during ออกแบบ the next step walks the design-fee instalments, then the quotation leads.
type Fee = NonNullable<NextStepInput["design"]>["instalments"][number];
const fees = (...bills: Fee["bill"][]): NextStepInput["design"] => ({ canCollect: true, feesPaid: false, hasQuotation: false,
  instalments: bills.map((bill, index) => ({ amount: ["750000", "750000", "1000000"][index], bill, billId: bill === "none" ? undefined : `bill-${index + 1}` })) });
const designAt = (design: NextStepInput["design"]) => at({ ...bkp, hasDesignPlan: true, design });
assert.deepEqual([designAt(fees("none", "none", "none"))?.task, designAt(fees("none", "none", "none"))?.row], ["issue-design-invoice", "1"]);
assert.equal(designAt(fees("none", "none", "none"))?.title, "ส่งมอบแบบแปลนให้ลูกค้า แล้วออกใบแจ้งชำระค่าออกแบบงวดที่ 1 · 7,500.00 บาท");
assert.deepEqual([designAt(fees("open", "none", "none"))?.task, designAt(fees("open", "none", "none"))?.row], ["prepare-design-payment", "bill-1"]);
assert.deepEqual([designAt(fees("settled", "none", "none"))?.task, designAt(fees("settled", "none", "none"))?.row], ["issue-design-invoice", "2"]);
assert.equal(designAt(fees("settled", "open", "none"))?.task, "prepare-design-payment");
assert.match(designAt(fees("settled", "settled", "none"))?.title ?? "", /^ส่งมอบครบทุกรายการให้ลูกค้า แล้วออกใบแจ้งชำระค่าออกแบบงวดที่ 3/);
assert.equal(designAt(fees("settled", "settled", "open"))?.task, "issue-quotation", "after instalment 3 is billed the quotation leads");
assert.equal(designAt(fees("settled", "settled", "settled"))?.task, "issue-quotation");
assert.equal(designAt({ ...fees("none", "none", "none")!, canCollect: false })?.task, "issue-quotation", "no collection once a signed contract folds the fee in");
assert.equal(at({ ...bkp, hasDesignPlan: true, can: { ...all, "billing.issue": false }, design: fees("none", "none", "none") })?.allowed, false, "shown but not allowed without billing.issue");
assert.equal(at({ ...bkp, hasDesignPlan: true, pendingPayments: 1, design: fees("open", "none", "none") })?.anchor, "pending", "a pending payment still comes first");
// Both brands have six steps: a paid-up case sits on the last one and is not complete until an executive closes it.
assert.equal(projectSteps("TARAVILLE").length, 6);
assert.equal(projectSteps("TARAVILLE")[5], "โอนและส่งมอบ");
// ADR 0091: a signed Taraville sale sits on the stage whose money is owed next.
for (const [label, stage] of [["วันทำสัญญา", 3], ["เงินดาวน์งวด 2", 4], ["ยอดคงเหลือ", 5], ["ค่าโอนกรรมสิทธิ์", 5]] as const)
  assert.equal(progressAt({ status: "contracted", instalment: { id: "x", label, needsAcceptance: false, accepted: false, hasInvoice: false, outstanding: true, isCreditCovered: false } })?.current, stage, label);
assert.deepEqual([projectSteps("BAAN_KUNAPAP").length, projectSteps("BAAN_KUNAPAP")[5]], [6, "ส่งมอบบ้าน"]);
assert.deepEqual([progressAt({ status: "contracted" })?.current, progressAt({ status: "contracted" })?.complete], [4, false]);
assert.deepEqual([progressAt({ ...paid })?.current, progressAt({ ...paid })?.complete], [5, false]);
assert.deepEqual([progressAt({ ...paid, hasHandover: true })?.current, progressAt({ ...paid, hasHandover: true })?.complete], [5, false]);
assert.deepEqual([progressAt({ status: "completed" })?.current, progressAt({ status: "completed" })?.complete], [5, true]);
assert.equal(progressAt({ status: "completed" })?.steps[4], "ผ่อนดาวน์");
assert.deepEqual([progressAt({ ...bkp, status: "contracted" })?.current, progressAt({ ...paid, ...bkp })?.current, progressAt({ ...paid, ...bkp })?.complete], [4, 5, false]);
assert.deepEqual([progressAt({ ...bkp, status: "completed" })?.current, progressAt({ ...bkp, status: "completed" })?.complete], [5, true]);
// ADR 0087 phase 3: the transfer-day amount comes before the balance bill; an unfinished house waits before the transfer.
const balanceRow = { label: "ยอดคงเหลือ", needsAcceptance: false, accepted: false, hasInvoice: false, outstanding: true, isCreditCovered: false };
assert.equal(at({ status: "contracted", instalment: balanceRow })?.task, "transfer-amount");
assert.equal(at({ status: "contracted", instalment: balanceRow, hasSettlement: true })?.task, "receive-transfer-day"); // ADR 0091: one amount, no invoice needed first
for (const hasInvoice of [false, true]) assert.equal(at({ status: "contracted", instalment: { ...balanceRow, label: "เงินดาวน์งวด 3", hasInvoice } })?.task, "receive-down-payment");
const waiting = at({ status: "contracted", isSettled: true, isHouseFinished: false });
assert.equal(waiting?.title, "รอบ้านสร้างเสร็จก่อนโอน");
assert.equal(waiting?.kind, "wait", "waiting for the house is not a missing right");
assert.equal(at({ status: "contracted", isSettled: true })?.task, "record-handover");
// ADR 0087: transfer rows stay out of the house received/outstanding figures.
const houseRow = { is_active: true, net_cents: "1000", charge_kind: "house" as const, balance: { outstanding_cents: "400", allocated_cents: "600" } };
const feeRow = { is_active: true, net_cents: "300", charge_kind: "transfer" as const, balance: { outstanding_cents: "100", allocated_cents: "200" } };
assert.deepEqual(moneySummary({ net: "1000", payments: [{ amount_cents: "800", totals: {} }], instalments: [houseRow, feeRow] }),
  { net: "1000", received: "600", outstanding: "400", transfer: { total: "300", outstanding: "100" } });
assert.equal(moneySummary({ net: "1000", payments: [], instalments: [houseRow] }).transfer, undefined);
console.log("case-progress ok");
