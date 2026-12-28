import assert from "node:assert/strict";
// @ts-expect-error node runs this file directly and needs the .ts extension
import { fillFromModel, type BriefModel, type ModelFillValues } from "./house-brief.ts";

const c101: BriefModel = { code: "C101", name: "บ้านชั้นเดียว", storeys: 1, bedrooms: 3, bathrooms: 2, usable_area_m2: "120.50" };
const c102: BriefModel = { code: "C102", name: "C102", storeys: 2, bedrooms: 4, bathrooms: null, usable_area_m2: "150.00" };
const empty: ModelFillValues = { model: "", stories: "", bedrooms: "", bathrooms: "", usable_area: "" };

// empty form: everything the model has is filled and remembered as form-filled
const a = fillFromModel(c101, empty, {});
assert.deepEqual(a.values, { model: "C101 บ้านชั้นเดียว", stories: "1", bedrooms: "3", bathrooms: "2", usable_area: "120.5" });
assert.deepEqual(a.kept, []);

// a model named after its code is not written twice
// switching with nothing touched: C101's values are replaced; a null model value (bathrooms) leaves the old one alone
const b = fillFromModel(c102, a.values, a.formFilled);
assert.deepEqual(b.values, { model: "C102", stories: "2", bedrooms: "4", bathrooms: "2", usable_area: "150" });
assert.deepEqual(b.filled, ["model", "stories", "bedrooms", "usable_area"]);

// typed values are never overwritten and are reported as kept
const typed = fillFromModel(c102, { ...a.values, bedrooms: "5", model: "C101 ปรับครัว" }, a.formFilled);
assert.equal(typed.values.bedrooms, "5");
assert.equal(typed.values.model, "C101 ปรับครัว");
assert.deepEqual(typed.kept, ["model", "bedrooms"]);
assert.equal(typed.values.stories, "2");

// a typed value stays kept across later picks (only form-filled values are remembered)
assert.equal(fillFromModel(c101, typed.values, typed.formFilled).values.bedrooms, "5");

// clearing the selection keeps every value
const cleared = fillFromModel(null, b.values, b.formFilled);
assert.deepEqual(cleared.values, b.values);
assert.deepEqual([cleared.filled, cleared.kept], [[], []]);

// values the user typed before any pick are kept
assert.deepEqual(fillFromModel(c101, { ...empty, stories: "3" }, {}).kept, ["stories"]);
console.log("house-brief-fill.check: ok");
