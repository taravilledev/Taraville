import assert from "node:assert/strict";
// @ts-expect-error Run directly using Node.
import { webContentArgs } from "./web-content-fields.ts";

const form = (entries: Record<string, string>) => { const data = new FormData(); for (const [key, value] of Object.entries(entries)) data.set(key, value); return data; };
const image = { path: "house-models/x/y.jpg", kind: "hero", caption: " หน้าบ้าน ", alt: "", floor: null };
const base = { status: "published", tagline: " บ้านสองชั้น ", description: "", highlights: "ห้องนอนใหญ่\n\n  ที่จอด 2 คัน  \n", images: JSON.stringify([image]) };

assert.deepEqual(webContentArgs("house_model", form({ ...base, starting_price: "2,590,000.5" })), {
  p_kind: "house_model", p_status: "published", p_tagline: "บ้านสองชั้น", p_description: "", p_highlights: ["ห้องนอนใหญ่", "ที่จอด 2 คัน"],
  p_images: [{ ...image, caption: "หน้าบ้าน" }], startingPrice: "2590000.5", p_slug: null, p_map_url: null, p_facilities: [],
});
assert.equal(webContentArgs("house_model", form({ ...base, starting_price: "" }))?.startingPrice, null);
assert.equal(webContentArgs("house_model", form({ ...base, starting_price: "0" })), null, "zero price");
assert.equal(webContentArgs("house_model", form({ ...base, starting_price: "abc" })), null, "bad price");
assert.equal(webContentArgs("house_model", form({ ...base, status: "live", starting_price: "" })), null, "bad status");
assert.equal(webContentArgs("house_model", form({ ...base, images: "{", starting_price: "" })), null, "bad images json");
assert.equal(webContentArgs("house_model", form({ ...base, highlights: Array(21).fill("x").join("\n"), starting_price: "" })), null, "too many highlights");

const dev = { ...base, slug: " Taraville-Ratchaphruek ", map_url: "", facilities: "สระว่ายน้ำ\nฟิตเนส" };
const args = webContentArgs("development", form(dev));
assert.equal(args?.p_slug, "taraville-ratchaphruek");
assert.equal(args?.p_map_url, null);
assert.deepEqual(args?.p_facilities, ["สระว่ายน้ำ", "ฟิตเนส"]);
assert.equal(args?.startingPrice, null, "development carries no price");
assert.equal(webContentArgs("development", form({ ...dev, map_url: "http://maps" })), null, "map must be https");
assert.equal(webContentArgs("development", form({ ...dev, slug: "two words" })), null, "bad slug");
assert.equal(webContentArgs("development", form({ ...dev, slug: "" })), null, "slug required");

console.log("PASS: web content form → sales_save_web_content arguments");
