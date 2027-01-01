import assert from "node:assert/strict";
// @ts-expect-error Node runs this check directly.
import { annexText, blankFields, dashedId, keptBlanks, paperInputSchema, paperProblem, paperValues, splitItems, usableAreaOf } from "./contract-form.ts";

const customer = { full_name: "Synthetic Buyer", phone: "0800000000", address: "", nickname: "", salesperson: "Synthetic Seller" };
const facts = { customer, property: null, form: null, development: "Synthetic Project", today: "2026-12-23" };
const fresh = paperValues(facts);
assert.deepEqual([fresh.place, fresh.contract_date, fresh.house_count, fresh.typist, fresh.deed_no], ["Synthetic Project", "2026-12-23", "1", "Synthetic Seller", ""]);
// A saved blank stays blank: the usual wording must not come back over what staff cleared.
assert.deepEqual([paperValues({ ...facts, form: { place: "", contract_date: "2026-12-20" } }).place, paperValues({ ...facts, form: {} }).typist], ["", ""]);

assert.ok(!blankFields(fresh, "", true).includes("witness_1"), "witnesses sign by hand");
assert.ok(blankFields(fresh, "", true).includes("address_road"));
assert.deepEqual([true, false].map(hasGap => blankFields(fresh, "", hasGap).includes("missed_count")), [true, false], "asked for only when the contract text leaves it open");
assert.ok(!blankFields(fresh, "1 Synthetic Rd", true).includes("address_road"), "the one-line address prints");
assert.ok(blankFields({ ...fresh, address_moo: "4" }, "1 Synthetic Rd", true).includes("address_road"), "one typed part replaces the one-line address");

const problem = (patch: object) => paperProblem({ ...fresh, ...patch }, "2026-12-23")?.field ?? null;
assert.deepEqual([problem({}), problem({ full_name: " " }), problem({ contract_date: "" }), problem({ id_card_no: "1-2345" }), problem({ id_card_no: "1-2345-67890-12-3" }),
  problem({ birth_date: "2030-01-01" }), problem({ birth_date: "0199-01-01" }), problem({ land_area: "fifty" }),
  problem({ missed_count: "3" }), problem({ missed_count: "0" }), problem({ missed_count: "สาม" })],
  [null, "full_name", "contract_date", "id_card_no", null, "birth_date", "birth_date", "land_area", null, "missed_count", "missed_count"]);
assert.deepEqual([dashedId("1234567890123"), dashedId("12345"), dashedId("12345678901239")], ["1-2345-67890-12-3", "1-2345", "1-2345-67890-12-3"]);

const saved = paperInputSchema.parse({ ...fresh, id_card_no: "1-2345-67890-12-3", address_moo: "4", deed_no: "D-1", missed_count: " 3 " });
assert.deepEqual([saved.customer.id_card_no, saved.customer.address_parts.moo, saved.plot.deed_no, saved.form.place, saved.form.missed_count, Object.keys(saved.form).length],
  ["1234567890123", "4", "D-1", "Synthetic Project", "3", 11]);
for (const bad of [{ id_card_no: "123" }, { contract_date: "" }, { full_name: "" }, { land_area: "x" }, { missed_count: "100" }]) assert.ok(!paperInputSchema.safeParse({ ...fresh, ...bad }).success);

const seller = { signer_name: "", contact: "", address_parts: {} }, summary = { details: { model: "A", usable_area: 120 }, down_cents: "0" };
const full = { seller: { signer_name: "S", contact: "0", address_parts: { house_no: "1", moo: "1", soi: "-", road: "-", subdistrict: "a", district: "b", province: "c" } }, contractText: "x",
  property: { location: { soi: "-", road: "-", subdistrict: "a", district: "b", province: "c" }, land_price_per_wah_cents: "100" }, summary };
const kept = (patch: object) => keptBlanks({ ...full, ...patch }).map((place: { id: string }) => place.id);
assert.deepEqual(kept({}), [], "a sale without a down payment has no count or date to fill");
assert.deepEqual(kept({ seller }), ["company.signer_name", "company.contact"], "the one-line address prints while the split one is empty");
assert.deepEqual(kept({ seller: { ...full.seller, address_parts: { house_no: "1" } } }).length, 6, "one part replaces the one-line address");
assert.equal(kept({ property: null }).length, 6);
assert.deepEqual([kept({ summary: { ...summary, down_cents: "100" } }), kept({ summary: { ...summary, down_cents: "100", down_count: 2 } })], [["summary.down_count"], ["summary.down_date"]]);
assert.deepEqual([kept({ summary: { details: {}, house: { usable_area_m2: 90 } } }), kept({ contractText: " " })], [["sale.model"], ["text.clause"]]);

// The booking summary and the contract print one area: what the sale agreed, and the house model's only while that is empty.
const house = { usable_area_m2: 120 };
assert.deepEqual([{ details: { usable_area: "125.5" }, house }, { details: { usable_area: "" }, house }, { details: {}, house: null }].map(usableAreaOf), ["125.5", "120", ""]);

assert.deepEqual(splitItems("- a\n\n b \n-c"), ["a", "b", "c"]);
assert.deepEqual([annexText(1, 2).includes("เงื่อนไขและของแถม"), annexText(0, 1).includes("1 ฉบับ"), annexText(0, 0)], [true, true, "-"]);
console.log("ok: the sale contract's fields, blanks and refusals");
