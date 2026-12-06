import assert from "node:assert/strict";
// @ts-expect-error Node runs this check directly.
import { maskPhone } from "./phone.ts";

assert.equal(maskPhone("0812345678"), "xxx-xxx-5678");
assert.equal(maskPhone("081-234-5678"), "xxx-xxx-5678");
assert.equal(maskPhone("+66 81 234 5678"), "xxx-xxx-5678");
assert.equal(maskPhone("+66812345678"), "xxx-xxx-5678");
assert.equal(maskPhone("1234"), "xxx-xxx-1234");
assert.equal(maskPhone("123"), "xxx-xxx-xxxx");
assert.equal(maskPhone(""), "");
assert.equal(maskPhone("  "), "");
assert.equal(maskPhone(null), "");
assert.equal(maskPhone(undefined), "");
assert.equal(maskPhone("no digits"), "");
for (const input of ["0812345678", "+66 81 234 5678", "123"]) assert.ok(!/\d{5}/.test(maskPhone(input)), "never more than 4 digits");
console.log("PASS: maskPhone");
