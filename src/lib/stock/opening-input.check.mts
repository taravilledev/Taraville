import assert from "node:assert/strict";
// @ts-expect-error Node runs this check directly.
import { bpToPercent, parseQuantity, percentToBp, satangToBaht, unitCostBaht } from "./opening-input.ts";

assert.equal(percentToBp("7"), 700);
assert.equal(percentToBp(" 7.5 "), 750);
assert.equal(percentToBp("7.25"), 725);
assert.equal(percentToBp("0"), 0);
assert.equal(percentToBp("100"), 10000);
for (const bad of ["", "-1", "100.01", "101", "7.255", "7,5", "abc", "1e2", ".5"]) assert.equal(percentToBp(bad), null, bad);
assert.equal(bpToPercent(700), "7");
assert.equal(bpToPercent(725), "7.25");
assert.equal(bpToPercent(750), "7.5");
assert.equal(bpToPercent(percentToBp("12.34")!), "12.34");

assert.equal(parseQuantity("5", 0), "5");
assert.equal(parseQuantity(" 2.5 ", 3), "2.5");
assert.equal(parseQuantity("2.500", 3), "2.500");
assert.equal(parseQuantity("1.5", 0), null);
assert.equal(parseQuantity("1.2345", 3), null);
for (const bad of ["", "0", "0.000", "-1", "abc", "1e3", ".5", "1,5"]) assert.equal(parseQuantity(bad, 3), null, bad);

assert.equal(unitCostBaht("10000", "5"), "20.00");
assert.equal(unitCostBaht("10000", "3"), "33.3333");
assert.equal(satangToBaht("12345"), "123.45");
assert.equal(satangToBaht("5"), "0.05");
assert.equal(satangToBaht("0"), "0.00");
assert.equal(satangToBaht(null), "");
console.log("opening-input.check passed");
