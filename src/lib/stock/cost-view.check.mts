import assert from "node:assert/strict";
// @ts-expect-error Node runs this check directly.
import { companyText, costHref, costPeriod, parseCostFilters, periodText, sharePercent, shownPart, sumCents, thaiMonth, thaiShortDate } from "./cost-view.ts"

const id = "0b61e458-cf54-4b95-87b2-927393b9478b"

// Filters: unknown values are dropped, not passed to the database.
assert.deepEqual(JSON.parse(JSON.stringify(parseCostFilters({ project: "x", company: "NOPE", kind: "a", group: "wages", category: "1", view: "date", show: "-5" }))), { show: 50 })
assert.deepEqual(JSON.parse(JSON.stringify(parseCostFilters({ project: id, group: ["labour", "other"], q: "  ช่าง ", show: "150" }))), { project: id, q: "ช่าง", show: 150 })
assert.equal(parseCostFilters({ show: "999999" }).show, 2000)
assert.equal(parseCostFilters({ show: "50.5" }).show, 50)

// URLs: a removed filter leaves the URL, an empty payee stays because it means "no payee".
const filters = parseCostFilters({ project: id, group: "labour", view: "payee", payee: "ก & ข" })
assert.equal(costHref(filters, { project: undefined, payee: undefined }), "/costs?group=labour&view=payee")
assert.equal(costHref(filters, { project: undefined, group: undefined, payee: "" }), "/costs?view=payee&payee=")
assert.equal(new URL(costHref(filters), "http://x").searchParams.get("payee"), "ก & ข")
assert.equal(costHref(parseCostFilters({})), "/costs")
assert.equal(costHref(parseCostFilters({}), { show: 100 }), "/costs?show=100")
assert.equal(parseCostFilters({ payee: "" }).payee, "")

// Year and month: a month needs a year, the range covers whole months, and both survive the URL.
const clean = (raw: Record<string, string>) => JSON.parse(JSON.stringify(parseCostFilters(raw)))
assert.deepEqual(clean({ month: "2", year: "abcd", status: "paid" }), { show: 50 })
assert.deepEqual(clean({ year: "2026", month: "13" }), { year: 2026, show: 50 })
assert.deepEqual(clean({ year: "2024", month: "2", status: "unpaid" }), { year: 2024, month: 2, status: "unpaid", show: 50 })
assert.deepEqual(costPeriod({ year: 2024, month: 2 }), { from: "2024-02-01", to: "2024-02-29" })
assert.deepEqual(costPeriod({ year: 2026, month: 12 }), { from: "2026-12-01", to: "2026-12-31" })
assert.deepEqual(costPeriod({ year: 2025 }), { from: "2025-01-01", to: "2025-12-31" })
assert.equal(costPeriod({ month: 2 }), null)
assert.equal(costHref(parseCostFilters({ year: "2026", month: "2", status: "unpaid" })), "/costs?year=2026&month=2&status=unpaid")
assert.equal(periodText({ year: 2026, month: 12 }), "ธันวาคม 2569")
assert.equal(periodText({ year: 2026 }), "ปี 2569")
const split = { amount_cents: "900", unpaid_cents: "200", count: 5, unpaid_count: 1 }
assert.deepEqual([shownPart(split, undefined), shownPart(split, "unpaid")], [{ cents: "900", count: 5 }, { cents: "200", count: 1 }])

assert.equal(thaiShortDate("2024-12-14"), "14 ธ.ค. 67")
assert.equal(thaiMonth("2025-02"), "กุมภาพันธ์ 68")
assert.equal(companyText(null, "customer_house"), "รับสร้างบ้าน")
assert.equal(companyText(null, null), "")
assert.equal(sharePercent("-100", "200"), 0)
assert.equal(sharePercent("50", "200"), 25)
assert.equal(sharePercent("50", "0"), 0)
assert.equal(sumCents(["100", "-30"]), "70")
console.log("cost-view.check passed")
