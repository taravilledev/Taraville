import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadWith } from "./load-for-check.mjs";
// @ts-expect-error node runs this file directly and needs the .ts extension
import { jobTitleLabels, jobTitleSchema, roleLabels, roleWithTitle } from "./staff-labels.ts";

// ADR 0080: two roles shown as ผู้บริหาร / พนักงาน, a job title is only a label.
assert.deepEqual(Object.keys(roleLabels), ["executive", "sale"]);
assert.equal(roleWithTitle("sale"), "พนักงาน");
assert.equal(roleWithTitle("sale", null), "พนักงาน");
assert.equal(roleWithTitle("sale", "sales"), "พนักงาน · ฝ่ายขาย");
assert.equal(roleWithTitle("executive", "accounting"), "ผู้บริหาร · บัญชี");
assert.deepEqual(jobTitleSchema.options, Object.keys(jobTitleLabels));
assert.equal(jobTitleSchema.safeParse("boss").success, false);

// The schema files spell the keys out (they load in sandboxed checks): they must list the same ones.
const titles = Object.keys(jobTitleLabels), load = loadWith({});
const { bootstrapSchema } = load("lib/sales/models.ts") as typeof import("./sales/models");
const { staffSchema } = load("lib/walkin/models.ts") as typeof import("./walkin/models");
for (const [where, field] of Object.entries({ "sales actor": bootstrapSchema.shape.actor.shape.job_title, "sales staff": bootstrapSchema.shape.staff.element.shape.job_title, "walk-in staff": staffSchema.shape.job_title })) {
  assert.deepEqual([...field.unwrap().unwrap().options], titles, `${where} must list the same job titles`);
}
// The database is asked by two-roles-staff.check.sql, which saves every title it lists: that list must be this one.
const databaseCheck = readFileSync(new URL("../../supabase/checks/two-roles-staff.check.sql", import.meta.url), "utf8");
assert.ok(databaseCheck.includes(`array[${titles.map(key => `'${key}'`).join(", ")}]`), "two-roles-staff.check.sql must save the same job titles");
console.log("staff-labels.check passed");
