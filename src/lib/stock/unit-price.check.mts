import assert from "node:assert/strict";
// @ts-expect-error node runs this file directly and needs the .ts extension
import { billAmounts, billVat, centsByPlace, formatUnitPrice, lineSatang, parseUnitPrice, plotLabel } from "./unit-price.ts";

assert.deepEqual(["1", "แปลง 1", "A-02"].map(plotLabel), ["แปลง 1", "แปลง 1", "แปลง A-02"]);
assert.equal(parseUnitPrice("41.3333"), "413333");
assert.equal(parseUnitPrice("41"), "410000");
assert.equal(parseUnitPrice(" 0.5 "), "5000");
assert.equal(parseUnitPrice("0"), "0");
for (const bad of ["", "-1", "1.23456", "abc", "1,5", "123456789"]) assert.equal(parseUnitPrice(bad), null, bad);
assert.equal(formatUnitPrice("413333"), "41.3333");
assert.equal(formatUnitPrice("100000"), "10.00");
assert.equal(formatUnitPrice("105000"), "10.50");
assert.equal(formatUnitPrice("100500"), "10.05");
assert.equal(formatUnitPrice("0"), "0.00");
// 3 x 41.3333 = 123.9999 -> 124.00 (12400 satang)
assert.equal(lineSatang("3", "413333"), "12400");
assert.equal(lineSatang("2.5", "1234567"), "30864"); // 2.5 x 123.4567 baht = 308.64175 baht = 30864.175 satang
assert.equal(lineSatang("1", "10700000"), "107000");
assert.equal(lineSatang("x", "1"), null);
assert.equal(billVat("included", 700, ["1070000"]), "70000");
assert.equal(billVat("added", 700, ["1000000", "-50"]), "69996"); // -3.5 satang rounds away from zero, as in Postgres
assert.equal(billVat("added", 700, ["50", "50"]), "8"); // 3.5 + 3.5: each line rounds first

// The mock-up's bill: 9,050.00 + VAT 633.50, split between a Project and the warehouse.
const goods = [["580000", "a"], ["135000", "a"], ["190000", ""]].map(([cents, projectId]) => ({ kind: "material" as const, cents, projectId }));
const added = billAmounts("added", 700, "63350", goods);
assert.deepEqual([added.preVat, added.vat, added.total, added.isVatOff], ["905000", "63350", "968350", false]);
assert.deepEqual(centsByPlace(goods.map((line, index) => ({ ...line, cents: added.lines[index] }))), [{ place: "a", cents: "765050" }, { place: "warehouse", cents: "203300" }]);
// A satang off goes to the largest line, so the places still add up to the bill.
const off = billAmounts("added", 700, "63351", goods);
assert.deepEqual([off.lines[0], off.total, off.isVatOff], ["620601", "968351", false]);
assert.equal(billAmounts("added", 700, "63551", goods).isVatOff, true); // 2.01 baht off
const included = billAmounts("included", 700, "70000", [{ kind: "material", cents: "1070000" }]);
assert.deepEqual([included.preVat, included.total, included.lines[0]], ["1000000", "1070000", "1070000"]);
assert.equal(billAmounts("none", 700, "5", goods).total, "905000");
assert.deepEqual(centsByPlace([{ kind: "discount", projectId: null, cents: "-5" }, { kind: "material", projectId: null, isExcluded: true, cents: "9" }]), [{ place: "overhead", cents: "-5" }, { place: "excluded", cents: "9" }]);
console.log("PASS: unit price parser, formatter and line amount");
