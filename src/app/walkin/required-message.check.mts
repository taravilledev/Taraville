import assert from "node:assert/strict";
// @ts-expect-error Run directly using Node.
import { requiredMessage } from "./required-message.ts";

const field = (type: string, valueMissing: boolean, customError = false, tagName = "INPUT") => ({ type, tagName, validity: { valueMissing, customError } });
assert.equal(requiredMessage(field("checkbox", true)), "ติ๊กช่องนี้ก่อนบันทึก");
assert.equal(requiredMessage(field("radio", true)), "เลือกช่องนี้ก่อนบันทึก");
assert.equal(requiredMessage(field("select-one", true, false, "SELECT")), "เลือกช่องนี้ก่อนบันทึก");
assert.equal(requiredMessage(field("text", true)), "กรอกช่องนี้ก่อนบันทึก");
assert.equal(requiredMessage(field("text", false)), null, "Other validity problems keep the browser message");
assert.equal(requiredMessage(field("text", true, true)), null, "Another component's custom message wins");
console.log("required-message: ok");
