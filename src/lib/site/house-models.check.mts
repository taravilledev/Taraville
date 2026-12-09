import assert from "node:assert/strict";

const { houseModelCardsSchema } = await import(new URL("./house-model-schema.ts", import.meta.url).href) as typeof import("./house-model-schema");

// Realistic card: series, tagline and hero omitted because they were null in the database.
const card = { slug: "c101", code: "C101", brand: "BAAN_KUNAPAP", name: "คอมแพค", storeys: 1, bedrooms: 3, bathrooms: 2, parking: 2, usable_area_m2: 110.5, min_land_wah2: 50, starting_price: 2590000.5 };
assert.equal(houseModelCardsSchema.safeParse([card]).success, true);
assert.equal(houseModelCardsSchema.safeParse([]).success, true);
assert.equal(houseModelCardsSchema.safeParse([{ ...card, hero: { path: "house-models/x/y.png", alt: "", caption: "หน้าบ้าน" } }]).success, true);
assert.equal(houseModelCardsSchema.safeParse([{ ...card, starting_price: "2590000.50" }]).success, false);
assert.equal(houseModelCardsSchema.safeParse([{ ...card, code: undefined }]).success, false);
assert.equal(houseModelCardsSchema.safeParse({ error: "boom" }).success, false);
console.log("house-models.check ok");
