import assert from "node:assert/strict";
import { loadWith } from "../load-for-check.mjs";

const { caseMoney } = loadWith()("lib/sales/case-money.ts") as typeof import("./case-money");
type Input = Parameters<typeof caseMoney>[0];
const today = "2026-12-25";
const row = (label: string, net: string, patch: Record<string, unknown> = {}) => ({ id: label, position: 1, label, charge_kind: "house", is_active: true, needs_acceptance: false, accepted_at: null,
  gross_cents: net, credit_cents: "0", net_cents: net, invoice_id: null, invoice_document_id: null, balance: null, ...patch });
const billed = (due: string, patch: Record<string, unknown> = {}) => ({ invoice_id: "bill", invoice_document_id: "paper", due_date: due, invoice_due_date: due, ...patch });
const finance = { pending: [], documents: [], design_plan: null, design_bills: [], design_legacy_has_payments: false, design_legacy_received_cents: "0" };
const read = (patch: Record<string, unknown>) => caseMoney({ sale: { id: "case", brand: "BAAN_KUNAPAP", status: "contracted", net_price_cents: null }, finance, reservation: null, closeout: null,
  agreement: { documents: [], instalments: [] }, summary: { net: null, received: "0" }, today, ...patch } as unknown as Input);
const money = (patch: Record<string, unknown>) => {
  const { label, value, received, due, overdue, rest } = read(patch);
  return `${label} ${value} = ${received} + ${due} (${overdue}) + ${rest}`;
};

// Quality house: billed and unpaid is due, late once its day has passed; what was never billed comes later.
const contract = { documents: [{ kind: "contract", state: "signed", payload: {} }], instalments: [
  row("งวดที่ 1", "100", billed("2026-12-01", { balance: { is_active: true, outstanding_cents: "0" } })),
  row("งวดที่ 2", "200", billed("2026-12-24")), row("งวดที่ 3", "300", billed(today)), row("งวดที่ 4", "400")] };
assert.equal(money({ agreement: contract, summary: { net: "1000", received: "100" } }), "มูลค่าโครงการ 1000 = 100 + 500 (200) + 400");
// The finance report counts instalments only, so the whole price before a contract goes by another name.
assert.deepEqual([read({ agreement: contract }).restLabel, read({}).restLabel], ["ยังไม่ออกบิล", "ยังไม่ทำสัญญา"]);
// Before a price the project is worth its design fee, and free design has no value to show.
const plan = (total: string, instalments: string[]) => ({ ...finance, design_plan: { total_cents: total, instalments } });
assert.equal(money({ finance: plan("900", ["300", "300", "300"]), summary: { net: null, received: "300" } }), "ค่าออกแบบ (ยังไม่มีมูลค่าสัญญา) 900 = 300 + 0 (0) + 600");
assert.equal(money({ finance: plan("0", ["0", "0", "0"]) }), "มูลค่าโครงการ null = 0 + 0 (0) + null");
// A separate design fee adds to the price and says its two parts.
const separate = { documents: [{ kind: "contract", state: "draft", payload: { design_fee_separate: true } }], instalments: [] };
assert.equal(money({ finance: plan("900", ["300", "300", "300"]), agreement: separate, summary: { net: "5000", received: "900" } }), "มูลค่าโครงการ 5900 = 900 + 0 (0) + 5000");

// Taraville: the booking money is due once the reservation contract exists, not before.
const sale = { id: "case", brand: "TARAVILLE", status: "reserved", net_price_cents: "10000" };
const reservation = { summary: { booking_cents: "1000" }, booking_contract_id: null, booking_received_cents: "400", booking_invoice: null };
assert.equal(money({ sale, reservation, summary: { net: "10000", received: "400" } }), "ราคาสุทธิ 10000 = 400 + 0 (0) + 9600");
assert.equal(money({ sale, reservation: { ...reservation, booking_contract_id: "paper", booking_invoice: { due_date: "2026-12-20", outstanding_cents: "600" } }, summary: { net: "10000", received: "400" } }),
  "ราคาสุทธิ 10000 = 400 + 600 (600) + 9000");
// Signed: the contract-day money and the down payments whose day has come are due; the balance waits for the settlement, and transfer charges are not the house price.
const signed = { documents: [], instalments: [row("วันทำสัญญา", "2000"), row("เงินดาวน์ งวดที่ 1", "500", { plan_date: "2026-12-01" }), row("เงินดาวน์ งวดที่ 2", "500", { plan_date: today }),
  row("เงินดาวน์ งวดที่ 3", "500", { plan_date: "2027-01-25" }), row("ยอดคงเหลือ", "5500"), row("ค่าโอน", "90", { charge_kind: "transfer" })] };
const contracted = { sale: { ...sale, status: "contracted" }, agreement: signed, summary: { net: "10000", received: "1000" } };
assert.equal(money(contracted), "ราคาสุทธิ 10000 = 1000 + 3000 (500) + 6000");
assert.equal(money({ ...contracted, finance: { ...finance, documents: [{ kind: "settlement", state: "issued" }] } }), "ราคาสุทธิ 10000 = 1000 + 8500 (500) + 500");
// Cancelled: only the closing agreement is owed.
assert.equal(money({ sale: { ...sale, status: "cancelled" }, summary: { net: "10000", received: "400" } }), "ราคาสุทธิ 10000 = 400 + 0 (0) + null");
assert.equal(money({ sale: { ...sale, status: "cancelled" }, closeout: { remaining_cents: "250" }, summary: { net: "10000", received: "400" } }), "ราคาสุทธิ 10000 = 400 + 250 (0) + null");
console.log("case money: ok");
