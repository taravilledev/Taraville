import assert from "node:assert/strict";

const { filterModels, NO_FILTER } = await import(new URL("./catalog-filter.ts", import.meta.url).href) as typeof import("./catalog-filter");

// Port of the prototype's catalog-filters.check.mjs (prices in baht here; the width filter is dropped).
const models = [
  { starting_price: 5_000_000, series: "hip", min_land_wah2: 48 },
  { starting_price: 5_010_000, series: "modern", min_land_wah2: 80 },
  { starting_price: 7_000_000, series: "modern", min_land_wah2: 75 },
  { starting_price: 7_010_000, series: "resort", min_land_wah2: 100 },
  { starting_price: 10_000_000, series: "resort", min_land_wah2: 132 },
  { starting_price: 10_010_000, series: "modern", min_land_wah2: 180 },
];
const prices = (filter: Partial<typeof NO_FILTER>) => filterModels(models, { ...NO_FILTER, ...filter }).map(model => model.starting_price / 1_000_000);

assert.deepEqual(prices({}), [5, 5.01, 7, 7.01, 10, 10.01]);
assert.deepEqual(prices({ budget: "under-5" }), [5]);
assert.deepEqual(prices({ budget: "5-to-7" }), [5.01, 7]);
assert.deepEqual(prices({ budget: "7-to-10" }), [7.01, 10]);
assert.deepEqual(prices({ budget: "over-10" }), [10.01]);
assert.deepEqual(prices({ budget: "5-to-7", series: "modern", land: "80" }), [5.01, 7]);
assert.deepEqual(prices({ budget: "5-to-7", series: "modern", land: "75" }), [7]);
assert.deepEqual(prices({ budget: "5-to-7", series: "resort", land: "75" }), []);
assert.deepEqual(prices({ land: "100" }), [5, 5.01, 7, 7.01]);

// Missing fields never match an active filter, but never block an inactive one.
const bare = [{}];
assert.equal(filterModels(bare, NO_FILTER).length, 1);
assert.equal(filterModels(bare, { ...NO_FILTER, budget: "under-5" }).length, 0);
assert.equal(filterModels(bare, { ...NO_FILTER, series: "modern" }).length, 0);
assert.equal(filterModels(bare, { ...NO_FILTER, land: "200" }).length, 0);
console.log("catalog-filter.check ok");
