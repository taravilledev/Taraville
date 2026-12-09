import assert from "node:assert/strict";
// @ts-expect-error Run directly using Node.
import { validityMessage } from "./required-message.ts";

const field = (type: string, valueMissing: boolean, customError = false, tagName = "INPUT") => ({ type, tagName, validity: { valueMissing, customError } });
assert.equal(validityMessage(field("checkbox", true)), "ติ๊กช่องนี้ก่อนบันทึก");
assert.equal(validityMessage(field("radio", true)), "เลือกช่องนี้ก่อนบันทึก");
assert.equal(validityMessage(field("select-one", true, false, "SELECT")), "เลือกช่องนี้ก่อนบันทึก");
assert.equal(validityMessage(field("text", true)), "กรอกช่องนี้ก่อนบันทึก");
assert.equal(validityMessage(field("text", false)), null, "A valid field gets no message");
assert.equal(validityMessage(field("text", true, true)), null, "Another component's custom message wins");

const invalid = (validity: Record<string, boolean>, extra: Record<string, string> = {}) =>
  ({ type: "text", tagName: "INPUT", ...extra, validity: { valueMissing: false, customError: false, ...validity } });
assert.equal(validityMessage(invalid({ patternMismatch: true }, { title: "ตัวอักษรอังกฤษ ตัวเลข และ - เท่านั้น" })), "ตัวอักษรอังกฤษ ตัวเลข และ - เท่านั้น", "pattern uses the field's own hint");
assert.equal(validityMessage(invalid({ patternMismatch: true })), "รูปแบบข้อมูลไม่ถูกต้อง");
assert.equal(validityMessage(invalid({ rangeUnderflow: true }, { min: "1" })), "กรอกตั้งแต่ 1 ขึ้นไป");
assert.equal(validityMessage(invalid({ rangeOverflow: true }, { max: "50" })), "กรอกไม่เกิน 50");
assert.equal(validityMessage(invalid({ stepMismatch: true })), "กรอกตัวเลขให้ถูกต้อง");
assert.equal(validityMessage(invalid({ patternMismatch: true, customError: true })), null, "custom message still wins");
console.log("required-message: ok");
