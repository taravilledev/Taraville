import assert from "node:assert/strict";
// @ts-expect-error Node runs this check directly.
import { paginate, parsePage } from "./paging.ts"

const rows = Array.from({ length: 120 }, (_, index) => index + 1)
const second = paginate(rows, 2)
assert.equal(second.rows.length, 50)
assert.equal(second.rows[0], 51)
assert.deepEqual([second.page, second.pageCount, second.first, second.last, second.total], [2, 3, 51, 100, 120])
assert.deepEqual(paginate(rows, 3).rows.length, 20)
// A page past the end or below the start is clamped, and an empty list is one empty page.
assert.equal(paginate(rows, 99).page, 3)
assert.equal(paginate(rows, 0).page, 1)
assert.deepEqual(paginate([], 1), { rows: [], page: 1, pageCount: 1, total: 0, first: 0, last: 0 })
assert.equal(paginate(rows, 1, 120).pageCount, 1)

assert.equal(parsePage("3"), 3)
for (const bad of ["", "0x2", "-1", "1.5", "abc", "1234567"]) assert.equal(parsePage(bad), 1, bad)
console.log("paging.check passed")
