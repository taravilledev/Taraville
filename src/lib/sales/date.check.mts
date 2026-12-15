import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const exports: Record<string, unknown> = {};
runInNewContext(ts.transpileModule(readFileSync(new URL("./date.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, { exports, Intl }, { timeout: 1000 });
const { ageOn, addMonths } = exports as typeof import("./date");
assert.equal(ageOn("1985-03-02", "2026-03-01"), 40, "day before the birthday");
assert.equal(ageOn("1985-03-02", "2026-03-02"), 41, "on the birthday");
assert.equal(ageOn("1985-12-31", "2026-01-15"), 40, "earlier month");
assert.equal(ageOn("", "2026-01-15"), null);
assert.equal(ageOn(undefined, "2026-01-15"), null);
assert.equal(ageOn("2030-01-01", "2026-01-15"), null, "future birth date");
assert.equal(addMonths("2027-01-05", 0), "2027-01-05");
assert.equal(addMonths("2027-01-05", 3), "2027-04-05");
assert.equal(addMonths("2027-11-15", 2), "2028-01-15", "crosses the year");
assert.equal(addMonths("2027-01-31", 1), "2027-02-28", "clamps to the month end");
assert.equal(addMonths("2028-01-31", 1), "2028-02-29", "leap year");
console.log("date.check: PASS");
