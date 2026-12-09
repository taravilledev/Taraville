import assert from "node:assert/strict";
// @ts-expect-error Run directly using Node.
import { houseModelArgs } from "./house-model-fields.ts";

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};
const full = { brand: "TARAVILLE", code: " M201 ", name: " Modern ", series: "M", storeys: "2", bedrooms: "0", bathrooms: "3", parking: "",
  usable_area_m2: "180.50", min_land_wah2: "60", frontage_m: "", depth_m: "20.5", is_active: "on" };

assert.deepEqual(houseModelArgs(form(full)), {
  p_brand: "TARAVILLE", p_code: "M201", p_name: "Modern", p_series: "M", p_storeys: 2, p_bedrooms: 0, p_bathrooms: 3, p_parking: null,
  p_usable_area_m2: 180.5, p_min_land_wah2: 60, p_frontage_m: null, p_depth_m: 20.5, p_is_active: true,
});
const unchecked: Record<string, string> = { ...full };
delete unchecked.is_active;
assert.equal(houseModelArgs(form(unchecked))?.p_is_active, false, "an unchecked box means inactive");
assert.equal(houseModelArgs(form({ ...full, code: "C 101" })), null, "space in code");
assert.equal(houseModelArgs(form({ ...full, brand: "OTHER" })), null, "unknown brand");
assert.equal(houseModelArgs(form({ ...full, name: "  " })), null, "blank name");
assert.equal(houseModelArgs(form({ ...full, storeys: "0" })), null, "storeys start at 1");
assert.equal(houseModelArgs(form({ ...full, bedrooms: "-1" })), null, "negative count");
assert.equal(houseModelArgs(form({ ...full, bedrooms: "1.5" })), null, "fractional count");
assert.equal(houseModelArgs(form({ ...full, depth_m: "0" })), null, "zero measure");
assert.equal(houseModelArgs(form({ ...full, depth_m: "1.234" })), null, "three decimals");
const noBrand: Record<string, string> = { ...full };
delete noBrand.brand;
assert.equal(houseModelArgs(form(noBrand)), null, "brand is required");
console.log("house-model-fields.check: ok");
