import assert from "node:assert/strict";
import { loadWith } from "../load-for-check.mjs";
import type { TaskName } from "./tasks";

const load = loadWith();
const { documentSteps, saleContractWait } = load("lib/sales/document-steps.ts") as typeof import("./document-steps");
const { collectionPoints, taskTab } = load("lib/sales/collection-points.ts") as typeof import("./collection-points");
type Input = Parameters<typeof documentSteps>[0];
const paper = (kind: string, number: string, patch: Record<string, unknown> = {}) => ({ id: number, kind, number, state: "issued", document_date: "2026-12-01", amount_cents: null, ...patch });
const row = (id: string, label: string, net: string, left: string, patch: Record<string, unknown> = {}) => ({ id, label, position: 1, charge_kind: "house", is_active: true, needs_acceptance: false, accepted_at: null,
  gross_cents: net, credit_cents: "0", net_cents: net, invoice_id: null, invoice_document_id: null, balance: { is_active: true, allocated_cents: "0", outstanding_cents: left, net_cents: net }, ...patch });
const finance = { pending: [], payments: [], documents: [], design_plan: null, design_bills: [], design_legacy_has_payments: false, design_legacy_received_cents: "0" };
const agreement = { is_settled: false, documents: [], instalments: [] };
const tasks = (...names: (TaskName | [TaskName, string])[]) => names.map(item => typeof item === "string" ? { name: item, label: item, group: "main" } : { name: item[0], row: item[1], label: item[0], group: "main" });
/** Each step as "title: note", with ✓ when done and → task when this person can do it now. */
const steps = (patch: Record<string, unknown>) => {
  const input = { sale: { id: "case", brand: "TARAVILLE", status: "reserved" }, finance, agreement, reservation: null, tasks: [], ...patch };
  return documentSteps({ ...input, points: collectionPoints(input as unknown as Parameters<typeof collectionPoints>[0]) } as unknown as Input)
    .map(step => `${step.isDone ? "✓ " : ""}${step.title}: ${step.note}${step.action ? ` → ${step.action.name}` : ""}`);
};
const expect = (actual: string[], wanted: string[], message: string) => assert.equal(actual.join("\n"), wanted.join("\n"), message);

// Taraville: a new draft can only start with the booking summary.
expect(steps({ sale: { id: "case", brand: "TARAVILLE", status: "draft" }, tasks: tasks("booking-summary") }).slice(0, 2), ["สรุปการจอง: ยังไม่ได้ทำ → booking-summary", "สัญญาจอง: ทำได้หลังทำสรุปการจอง"], "Booking comes first");
// Reserved: papers that no longer match the plot or price do not count, and booking money must be complete before the sale contract.
const summary = { id: "s", number: "SU1", development: "", plot: "A1", total_cents: "1000000", booking_cents: "100000" };
const reservation = { active: true, options: [], summary, booking_contract_id: "B1", is_taken: true, booking_received_cents: "60000", is_finished: false };
const reserved = steps({ reservation, finance: { ...finance, documents: [paper("summary", "SU1"), paper("booking", "B0"), paper("booking", "B1")] }, tasks: tasks("prepare-payment") });
expect(reserved.slice(0, 4), ["✓ สรุปการจอง: SU1", "✓ สัญญาจอง: B1 กันแปลงแล้ว", "รับเงินจอง: ค้าง 400.00 จาก 1,000.00 บาท → prepare-payment", "สัญญาจะซื้อจะขาย: ต้องรับเงินจองให้ครบก่อน รับแล้ว 600.00 จาก 1,000.00 บาท"], "Each paper waits for the one before it");
assert.equal(saleContractWait("reserved", { ...reservation, booking_received_cents: "100000" } as never), null, "Paid in full, nothing holds the sale contract back");
assert.match(saleContractWait("reserved", { ...reservation, booking_contract_id: null } as never) ?? "", /ต้องมีสัญญาจอง/);
// Contracted: the transfer papers open only after every down payment.
const signed = { ...finance, documents: [paper("summary", "SU1"), paper("booking", "B1"), paper("contract", "C1", { state: "signed" })] };
const downs = (left: string) => ({ ...agreement, instalments: [row("1", "เงินจอง", "100", "0"), row("2", "วันทำสัญญา", "100", "0"), row("3", "เงินดาวน์งวด 1", "50", "0"), row("4", "เงินดาวน์งวด 2", "50", left), row("5", "ยอดคงเหลือ", "700", "700")] });
const contracted = { sale: { id: "case", brand: "TARAVILLE", status: "contracted" }, finance: signed, tasks: tasks("receive-down-payment", "transfer-amount") };
expect(steps({ ...contracted, agreement: downs("50") }).slice(3), ["✓ สัญญาจะซื้อจะขาย: C1 ลงนามแล้ว", "ใบแจ้งชำระและใบเสร็จงวดดาวน์: รับแล้ว 1 จาก 2 งวด → receive-down-payment", "สรุปยอดวันโอนและใบแจ้งชำระวันโอน: ทำได้หลังรับดาวน์ครบ"], "Down payments first");
assert.match(steps({ ...contracted, agreement: downs("0") }).at(-1)!, /→ transfer-amount$/, "Every down payment is in, so the transfer-day amount is next");

// Quality house: free design has no invoice; the contract follows an accepted quotation; money waiting to be confirmed is named.
const bkp = { sale: { id: "case", brand: "BAAN_KUNAPAP", status: "contracted" } };
const quote = { id: "Q", kind: "quotation", state: "accepted", number: "Q1", revision: 2, version: 1, evidence_path: null, payload: { price_set: true, total_cents: "100" } };
const contract = { id: "C", kind: "contract", state: "signed", number: "C1", parent_id: "Q", revision: 1, version: 1, evidence_path: null, payload: { total_cents: "100" } };
const built = steps({ ...bkp, finance: { ...finance, design_plan: { tier: "under150", total_cents: "0", instalments: ["0", "0", "0"], note: "" }, pending: [{ id: "P" }] },
  agreement: { ...agreement, documents: [quote, contract], instalments: [row("1", "งวด 1", "50", "0", { invoice_document_id: "I1" }), row("2", "งวด 2", "50", "50")] }, tasks: tasks(["issue-invoice", "2"], ["confirm-payment", "P"]) });
expect(built, ["✓ ค่าออกแบบ: ออกแบบฟรี ไม่มีใบแจ้งชำระ", "✓ ใบเสนอราคา: ฉบับที่ 2 ลูกค้ายอมรับแล้ว", "✓ สัญญาก่อสร้าง: C1 ลงนามแล้ว", "ใบแจ้งชำระงวดงาน: ออกแล้ว 1 จาก 2 งวด → issue-invoice",
  "ใบเสร็จรับเงิน: มีเงินเข้ารอยืนยัน 1 รายการ → confirm-payment"], "Quality-house papers in order");

// A money page goes back to the stage the money belongs to.
const back = (name: TaskName, id: string | undefined, status = "contracted", brand = "TARAVILLE") => taskTab({ name, row: id }, { brand, status } as Parameters<typeof taskTab>[1], downs("50").instalments as unknown as Parameters<typeof taskTab>[2]);
assert.equal([back("prepare-instalment", "2"), back("issue-invoice", "4"), back("prepare-instalment", "5"), back("prepare-payment", undefined, "reserved"), back("prepare-payment", undefined), back("receive-down-payment", undefined), back("receive-transfer-day", undefined), back("prepare-instalment", "2", "contracted", "BAAN_KUNAPAP")].join(" "),
  "sale-contract down transfer booking money down transfer money");
console.log("PASS: papers in order, what each waits for, who can do the next one, and where a money page returns");
