import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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

// The schema files spell the keys out (they load in sandboxed checks): they must match the label map and the database CHECK.
const literal = `z.enum(${JSON.stringify(Object.keys(jobTitleLabels)).replaceAll(",", ", ")}).nullish()`;
for (const file of ["../lib/sales/models.ts", "../lib/walkin/models.ts"]) {
  assert.ok(readFileSync(new URL(file, import.meta.url), "utf8").includes(literal), `${file} must list the job-title keys: ${literal}`);
}
const migration = readFileSync(new URL("../../supabase/migrations/20261208110000_two_roles_staff.sql", import.meta.url), "utf8");
assert.ok(migration.includes(`check (job_title in (${Object.keys(jobTitleLabels).map(key => `'${key}'`).join(", ")}))`), "database CHECK must list the same keys");
console.log("staff-labels.check passed");
