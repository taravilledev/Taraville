import assert from "node:assert/strict";
// @ts-expect-error Node runs this check directly.
import { legacyHref, parseLegacyParams } from "./legacy-params.ts"

const both = ["product", "supplier"] as const
const plain = parseLegacyParams({}, both)
assert.deepEqual(plain, { kind: "product", status: "undecided", sort: "most_bought", search: "", left: false, page: 1 })
// A kind the caller has no grant for falls back to one they have; unknown values fall back to the defaults.
assert.equal(parseLegacyParams({ kind: "product" }, ["supplier"]).kind, "supplier")
assert.equal(parseLegacyParams({ kind: "supplier" }, both).kind, "supplier")
assert.deepEqual(parseLegacyParams({ kind: "job", status: "x", sort: ["name"], page: "-3", q: 5 }, both), plain)
for (const bad of ["0", "1.5", "abc", "1234567", ""]) assert.equal(parseLegacyParams({ page: bad }, both).page, 1, bad)
assert.equal(parseLegacyParams({ page: "7" }, both).page, 7)
assert.equal(parseLegacyParams({ q: `  ${"x".repeat(300)}  ` }, both).search.length, 200)
// The URL keeps only what differs from the defaults, and round-trips.
assert.equal(legacyHref(plain), "/stock/catalog/legacy?kind=product")
const busy = { kind: "product", status: "skipped", sort: "name", search: "a b", left: true, page: 3 } as const
assert.equal(legacyHref(busy), "/stock/catalog/legacy?kind=product&status=skipped&sort=name&q=a+b&left=1&page=3")
const query = Object.fromEntries(new URL(legacyHref(busy), "http://x").searchParams)
assert.deepEqual(parseLegacyParams(query, both), busy)
assert.equal(legacyHref(busy, { status: "all", page: 1 }), "/stock/catalog/legacy?kind=product&status=all&sort=name&q=a+b&left=1")
// Only left=1 turns the old-system balance filter on.
for (const value of ["0", "true", "", undefined]) assert.equal(parseLegacyParams({ left: value }, both).left, false, String(value))
console.log("legacy-params.check passed")
