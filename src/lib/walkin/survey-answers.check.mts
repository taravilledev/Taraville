import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
// @ts-expect-error Node runs this check directly.
import * as questions from "./survey-questions.ts";

const exports: Record<string, unknown> = {};
const compiled = ts.transpileModule(readFileSync(new URL("./survey-answers.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
runInNewContext(compiled, { exports, require: () => questions }, { timeout: 1000 });
const { surveyAnswer, surveyAnswerGroups } = exports as typeof import("./survey-answers");

assert.equal(surveyAnswer({ layout: ["2 ห้องนอน", "อื่นๆ"], layout_other: "ห้องพระ" }, "layout"), "2 ห้องนอน · อื่นๆ · ห้องพระ");
assert.equal(surveyAnswer({}, "layout"), "");

const keysOf = (groups: ReturnType<typeof surveyAnswerGroups>) => groups.flatMap(group => group.questions.map(question => question.key));
for (const brand of ["BAAN_KUNAPAP", "TARAVILLE"] as const) {
  const groups = surveyAnswerGroups(brand, {});
  const keys = keysOf(groups);
  assert.ok(!keys.includes("channel"), `${brand}: channel moved to the contact card`);
  assert.equal(new Set(keys).size, keys.length, `${brand}: a question shows twice`);
  assert.deepEqual(groups.at(-1)?.label, "อื่นๆ", `${brand}: sales_staff stays visible`);
  assert.ok(keysOf([groups.at(-1)!]).includes("sales_staff"));
}

// A legacy answer is hidden when empty and shown when stored.
assert.ok(!keysOf(surveyAnswerGroups("BAAN_KUNAPAP", {})).includes("monthly_installment"));
assert.ok(keysOf(surveyAnswerGroups("BAAN_KUNAPAP", { monthly_installment: "6,000-8,000" })).includes("monthly_installment"));

console.log("survey-answers ok");
