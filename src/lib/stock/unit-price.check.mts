import assert from "node:assert/strict";
// @ts-expect-error node runs this file directly and needs the .ts extension
import { formatUnitPrice, lineSatang, parseUnitPrice } from "./unit-price.ts";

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
console.log("PASS: unit price parser, formatter and line amount");
