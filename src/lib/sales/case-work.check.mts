// The lists must show the same stage as the project page, also while a paid-up or closed project still owes its design fee.
import assert from "node:assert/strict";
import { loadWith } from "../load-for-check.mjs";

const { caseWork } = loadWith({})("lib/sales/case-work.ts") as typeof import("./case-work");

type Facts = Parameters<typeof import("./case-work")["caseWork"]>[1];
const input: Facts["input"] = { hasNetPrice: true, hasDesignPlan: true, hasSummary: false, hasBookingContract: false, isPlotTaken: false, isHouseFinished: false, hasSettlement: false,
  isBookingPaid: false, isBookingDue: true, pendingPayments: 0, refundsToAct: 0, plotHeld: false, isSettled: true, hasHandover: false, canComplete: true,
  quotations: { offered: 0, accepted: 1 }, contract: "signed", instalment: null, design: undefined };
const work = (status: "contracted" | "completed", facts: Partial<Facts["input"]> = {}, designOutstanding = true) => caseWork({ id: "case", brand: "BAAN_KUNAPAP", status },
  { pending: 0, acceptance: 0, refunds: 0, overdue: 0, designOutstanding, input: { ...input, ...facts } }, { "contract.sign": true, "billing.issue": true });
const read = ({ stage, track, action }: ReturnType<typeof work>) => [stage, track.current, track.status, action?.title ?? null];

assert.deepEqual(read(work("contracted")), ["ส่งมอบบ้าน", 5, "active", "บันทึกวันส่งมอบบ้าน"], "Paid up, design fee owed: the handover stage");
assert.deepEqual(read(work("contracted", { hasHandover: true })), ["ส่งมอบบ้าน", 5, "active", "ปิดโครงการ"], "The owed fee does not hide the closing step");
assert.deepEqual(read(work("completed")), ["ส่งมอบบ้าน", 5, "done", "ติดตามค่าออกแบบ"], "Closed, design fee owed: closed, with the fee as the next work");
assert.deepEqual(read(work("completed", {}, false)), ["ส่งมอบบ้าน", 5, "done", null], "Closed and paid in full: nothing left");
assert.deepEqual(read(work("contracted", { isSettled: false })).slice(0, 3), ["รับชำระ", 4, "active"], "Contract money still owed: the money stage");
console.log("PASS: the lists show the project page's stage while the design fee is owed");
