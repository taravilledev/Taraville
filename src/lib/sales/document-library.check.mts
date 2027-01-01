import assert from "node:assert/strict";
import { loadWith } from "../load-for-check.mjs";

const { documentLibrary } = loadWith({})("lib/sales/document-library.ts") as typeof import("./document-library");

const quote = { id: "q1", kind: "quotation", state: "accepted", number: "Q1", revision: 1, parent_id: null, payload: { total_cents: "10000", price_set: true } };
const contract = { ...quote, id: "c1", kind: "contract", number: "C1", state: "signed", parent_id: "q1" };
const docs = [quote, { ...quote, id: "q2", number: "Q2", revision: 2 }, contract,
  { ...contract, id: "c0", number: "C0", state: "cancelled" }];
const finance = { documents: docs.map(doc => ({ ...doc, document_date: "2026-11-08", amount_cents: null })), };
const rows = documentLibrary(finance, { documents: docs }, "BAAN_KUNAPAP");
assert.equal(rows.length, 4, "Joining projections must not duplicate documents");
assert.equal(rows.find(doc => doc.id === "q1")?.history, false);
assert.equal(rows.find(doc => doc.id === "q2")?.history, true, "Current quote follows the actual contract binding, not the newest accepted revision");
assert.match(rows.find(doc => doc.id === "q1")?.note ?? "", /C1/);
assert.equal(rows.find(doc => doc.id === "c0")?.history, true);
assert.equal(rows.find(doc => doc.id === "q1")?.amount, "10000");
assert.equal(rows.find(doc => doc.id === "q1")?.date, "2026-11-08");
assert.equal(documentLibrary({ documents: [] }, { documents: [{ ...quote, payload: { price_set: false, total_cents: "0" } }] }, "BAAN_KUNAPAP")[0].amount, null);
assert.equal(documentLibrary({ documents: [] }, { documents: [{ ...quote, state: "cancelled", payload: { price_set: false, total_cents: "0" } }] }, "BAAN_KUNAPAP")[0].status, "ยกเลิกแล้ว");
assert.equal(documentLibrary({ documents: [{ id: "r", kind: "receipt", number: "R", state: "issued", document_date: "2026-11-08", amount_cents: "10" }] }, { documents: [] }, "BAAN_KUNAPAP")[0].group, "receipt");
assert.equal(documentLibrary({ documents: [] }, { documents: [] }, "BAAN_KUNAPAP").length, 0);
const concurrent = documentLibrary({ documents: [] }, { documents: [quote, contract,
  { ...contract, id: "awaiting", state: "awaiting_signature" },
  { ...contract, id: "new-draft", state: "draft", parent_id: "q1", revision: 3 },
] }, "BAAN_KUNAPAP");
assert.equal(concurrent.find(doc => doc.id === "c1")?.history, false, "Signed contract remains visible alongside a newer draft");
assert.equal(concurrent.find(doc => doc.id === "awaiting")?.history, false, "Awaiting-signature work is visible outside passive history");
assert.equal(concurrent.find(doc => doc.id === "new-draft")?.history, false);
assert.equal(documentLibrary({ documents: [] }, { documents: [{ ...quote, state: "mystery" }] }, "BAAN_KUNAPAP")[0].tone, "inactive", "An unknown state renders as inactive, never blank");
assert.equal(rows.find(doc => doc.id === "q1")?.tone, "success");
assert.equal(rows.find(doc => doc.id === "c0")?.tone, "inactive");
const paper = (id: string, document_date: string, state = "issued") => ({ id, kind: "summary", number: id, state, document_date, amount_cents: null });
const papers = documentLibrary({ documents: [paper("SU1", "2026-12-01"), paper("SU2", "2026-12-01"), paper("SU3", "2026-12-05", "cancelled")] }, { documents: [] }, "BAAN_KUNAPAP");
assert.deepEqual([...papers.map(doc => [doc.id, doc.history])], [["SU3", true], ["SU2", false], ["SU1", true]], "Only the newest booking summary in force stays in front");
assert.deepEqual((["BAAN_KUNAPAP", "TARAVILLE"] as const).map(brand => documentLibrary({ documents: [] }, { documents: [contract] }, brand)[0].title), ["สัญญาก่อสร้าง", "สัญญาจะซื้อจะขาย"], "Each brand's contract carries its own name");
const [billingNote] = documentLibrary({ documents: [{ id: "n", kind: "billing_note", number: "INV70-0005", state: "issued", document_date: "2027-01-15", amount_cents: "10" }] }, { documents: [] }, "BAAN_KUNAPAP");
assert.deepEqual([billingNote.group, billingNote.tone], ["billing_note", "progress"], "TV-1: never grouped with ใบแจ้งชำระ, never green");
console.log("PASS: exact contract binding, revision history, merged dates/amounts and receipt grouping");
