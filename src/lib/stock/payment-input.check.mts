import assert from "node:assert/strict";
// @ts-expect-error Node runs this check directly.
import { bahtToCents, netFor, paymentAmounts, vatFor, withholdingFor } from "./payment-input.ts"

// Withholding, with the customer's own two examples (ADR 0094).
assert.equal(withholdingFor("none", "8650000"), "0")
assert.equal(withholdingFor("deducted", "8650000"), "259500")
assert.equal(netFor("deducted", "8650000", "259500", "0"), "8390500")
assert.equal(withholdingFor("company", "800000"), "24742")
assert.equal(netFor("company", "800000", "24742", "0"), "800000")
assert.equal(withholdingFor("deducted", "50"), "2") // 1.5 satang rounds up
assert.equal(netFor("deducted", "100", "100", "7"), null)
// VAT is on the amount before VAT and before the deduction: 10,000 + 700 - 300. The tax a company adds is part of the cost.
assert.equal(vatFor("deducted", "1000000", "30000"), "70000")
assert.equal(netFor("deducted", "1000000", "30000", "70000"), "1040000")
assert.equal(vatFor("company", "800000", "24742"), "57732")
assert.equal(vatFor("none", "50", "0"), "4") // 3.5 satang rounds up

assert.equal(bahtToCents("86,500"), "8650000")
assert.equal(bahtToCents(" 1,881.5 "), "188150")
for (const text of ["", "-5", "1.234", "abc", "1e3", "."]) assert.equal(bahtToCents(text), null, text)

const today = "2026-12-23"
const fields = { projectId: "p", plotId: "", categoryId: "c", payee: "ช่าง", detail: "", claimedOn: today, isPaid: true, paidOn: "", mode: "none" as const, amount: "86,500", hasVat: false, vat: "junk", withheld: "junk", taxBillCompany: "" }
assert.deepEqual(paymentAmounts(fields, today), { netCents: "8650000", withheldCents: "0", vatCents: "0" }) // no tick: the tax box is not read
assert.deepEqual(paymentAmounts({ ...fields, mode: "deducted", withheld: "2,595" }, today), { netCents: "8390500", withheldCents: "259500", vatCents: "0" })
assert.deepEqual(paymentAmounts({ ...fields, mode: "company", withheld: "2595" }, today), { netCents: "8650000", withheldCents: "259500", vatCents: "0" })
assert.deepEqual(paymentAmounts({ ...fields, mode: "deducted", withheld: "2595", hasVat: true, vat: "6,055" }, today), { netCents: "8996000", withheldCents: "259500", vatCents: "605500" })
for (const [patch, field] of [
  [{ projectId: "" }, "projectId"], [{ categoryId: "" }, "categoryId"], [{ payee: "  " }, "payee"], [{ claimedOn: "2026-12-24" }, "claimedOn"], [{ claimedOn: "" }, "claimedOn"],
  [{ claimedOn: "2026-12-01", paidOn: "2026-12-24" }, "paidOn"], [{ amount: "0" }, "amount"], [{ hasVat: true, vat: "" }, "vat"], [{ hasVat: true, vat: "0" }, "vat"], [{ hasVat: true, vat: "86500" }, "vat"], [{ mode: "deducted", withheld: "" }, "withheld"], [{ mode: "deducted", withheld: "86500" }, "withheld"],
] as const) {
  const result = paymentAmounts({ ...fields, ...patch }, today)
  assert.equal("field" in result && result.field, field, JSON.stringify(patch))
}
// Paid after the claim is fine. A waiting payment has no paid date, so a leftover one is not read.
assert.ok("netCents" in paymentAmounts({ ...fields, claimedOn: "2026-12-01", paidOn: "2026-12-02" }, today))
assert.ok("netCents" in paymentAmounts({ ...fields, isPaid: false, paidOn: "2027-01-01" }, today))
console.log("payment-input.check passed")
