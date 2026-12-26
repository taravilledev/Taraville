// Run: node src/lib/sales/adjustment-draft.check.mts
import assert from "node:assert/strict";
import { loadWith } from "../load-for-check.mjs";

const load = loadWith({});
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));
const { amendProblem, amendTotals, cancelText, closingAmounts, moneyInHand, retainedFor, scheduleChange, typedCents } = load("lib/sales/adjustment-draft.ts") as typeof import("./adjustment-draft");

assert.equal(typedCents("1,250.5"), "125050");
for (const wrong of ["", "abc", "-1", "1.234"]) assert.equal(typedCents(wrong), null, `"${wrong}" is not an amount`);

// Money in hand is received less paid back; money only promised back is still in hand.
assert.equal(moneyInHand([{ amount_cents: "10000", totals: { refunded_cents: "2500", reserved_refund_cents: "1000" } }, { amount_cents: "500", totals: {} }]), "8000");

// Closing: the company is owed more, owed exactly what it has, or gives some back. One of the two is always zero.
assert.deepEqual(plain(closingAmounts("8000", "10000")), { retained_cents: "10000", received_cents: "8000", remaining_cents: "2000", refund_due_cents: "0" });
assert.deepEqual(plain(closingAmounts("8000", "8000")), { retained_cents: "8000", received_cents: "8000", remaining_cents: "0", refund_due_cents: "0" });
assert.deepEqual(plain(closingAmounts("8000", "3000")), { retained_cents: "3000", received_cents: "8000", remaining_cents: "0", refund_due_cents: "5000" });
assert.deepEqual(plain(closingAmounts("8000", null)), { received_cents: "8000" }, "nothing is claimed before the amount is typed");
assert.equal(retainedFor("none", "8000", ""), "8000");
assert.equal(retainedFor("all", "8000", ""), "0");
assert.equal(retainedFor("amount", "8000", "30"), "3000");
assert.equal(retainedFor("amount", "8000", ""), null);
assert.equal(cancelText("all", " ย้ายงาน "), "ยกเลิกการจอง/สัญญา · คืนเงินทั้งหมด · เหตุผล: ย้ายงาน", "the text the database keeps does not change");

// The old and new instalment table: a row still being typed has no new amount, and then there is no new total either.
const before = [{ id: "a", label: "งวด 1", gross_cents: "100000", credit_cents: "0" }, { id: "b", label: "งวด 2", gross_cents: "200000", credit_cents: "0" }];
const typed = scheduleChange({ previous_schedule: before, revised_amounts: [{ id: "a", gross_cents: "150000", credit_cents: "0" }, { id: "b", gross_cents: "180000", credit_cents: "0" }] });
assert.deepEqual([typed.before, typed.after, ...typed.rows.map(row => row.change)], ["300000", "330000", "50000", "-20000"]);
const half = scheduleChange({ previous_schedule: before, revised_amounts: [{ id: "a", gross_cents: "150000", credit_cents: "0" }] });
assert.deepEqual([half.before, half.after, half.rows[1].change], ["300000", undefined, undefined]);

const rows = [{ id: "a", label: "งวด 1", oldGross: "100000", gross: "1000", credit: "0" }, { id: "b", label: "งวด 2", oldGross: "200000", gross: "2,400", credit: "100" }];
assert.equal(amendProblem(rows), null);
assert.deepEqual(plain(amendTotals(rows)), { total: "340000", change: "40000" });
assert.deepEqual(plain(amendTotals([{ ...rows[0], gross: "400" }])), { total: "40000", change: "-60000" });
assert.equal(amendTotals([{ ...rows[0], gross: "" }]), null);
assert.equal(amendProblem([rows[0], { ...rows[1], gross: "x" }])?.field, "gross_b");
assert.equal(amendProblem([{ ...rows[0], credit: "" }])?.field, "credit_a");
assert.equal(amendProblem([{ ...rows[0], credit: "1000.01" }])?.field, "credit_a", "credit above the new amount");

// Each task opens on the document it corrects; the design bill is known by its own id, not the document's.
const { savedDocumentId } = load("app/(backoffice)/sales/[id]/tasks/saved-document.ts") as typeof import("../../app/(backoffice)/sales/[id]/tasks/saved-document");
const records = { finance: { design_bills: [{ id: "bill", document_id: "bill-paper" }], documents: [{ id: "old", kind: "settlement", state: "cancelled" }, { id: "now", kind: "settlement", state: "issued" }] },
  agreement: { documents: [{ id: "draft", kind: "contract", state: "draft" }] }, reservation: { booking_contract_id: "booking" } } as unknown as Parameters<typeof savedDocumentId>[1];
for (const [name, row, id] of [["fix-receipt", "r", "r"], ["cancel-invoice", "i", "i"], ["cancel-design-invoice", "bill", "bill-paper"], ["transfer-amount", undefined, "now"],
  ["change-unit", undefined, "booking"], ["release", undefined, "booking"], ["amend", undefined, undefined]] as const) assert.equal(savedDocumentId({ name, row }, records), id, name);
const signed = { ...records, agreement: { documents: [{ id: "signed", kind: "contract", state: "signed" }] } } as unknown as typeof records;
assert.equal(savedDocumentId({ name: "change-unit" }, signed), "signed", "a signed contract outranks the booking");

console.log("PASS: closing amounts, refund choice, money in hand, amendment totals and the document each task opens on");
