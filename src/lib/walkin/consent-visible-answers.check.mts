import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as jsxRuntime from "react/jsx-runtime";
import ts from "typescript";

const imports: Record<string, unknown> = {
  react: React,
  "react/jsx-runtime": jsxRuntime,
  "@/lib/walkin/privacy": { PRIVACY_NOTICE: { choices: {} } },
  "@/lib/walkin/phone": {},
  "./notice-dialog": { NoticeDialog: () => null, NoticeLink: () => null },
  "./versioned-notice": { VersionedNotice: () => null },
  "./actions": { saveLead: () => null },
  "lucide-react": { Pencil: () => null },
  "./action-form": { ActionForm: ({ children }: { children: unknown }) => children },
  "./contact-fields": { ContactFields: () => null },
  "./survey-groups": { SurveyGroups: () => createElement("input", { name: "survey.test" }) },
  "./unsaved-changes-guard": { UnsavedChangesGuard: () => null },
  "./form-draft": { formHasDraft: () => false },
};
function load(file: string) {
  const exports = {};
  const source = readFileSync(new URL(file, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  runInNewContext(compiled, { exports, require: (name: string) => {
    if (name.endsWith(".css")) return { default: {} };
    assert.ok(name in imports, "Unexpected dependency " + name);
    return imports[name];
  } }, { timeout: 1000 });
  return exports;
}

// Real style-constant modules and the real consent / step components; everything else above is an inert stand-in.
imports["@/components/form-card"] = load("../../components/form-card.ts");
imports["@/components/action-link-styles"] = load("../../components/action-link-styles.ts");
imports["./walkin-form-styles"] = load("../../app/(backoffice)/walkin/walkin-form-styles.ts");
imports["./consent-fields"] = load("../../app/(backoffice)/walkin/consent-fields.tsx");
imports["./walkin-steps"] = load("../../app/(backoffice)/walkin/walkin-steps.tsx");
const { LeadForm } = load("../../app/(backoffice)/walkin/lead-form.tsx") as typeof import("../../app/(backoffice)/walkin/lead-form");
const staff = { role: "sale", id: "staff" } as Parameters<typeof LeadForm>[0]["staff"];
for (const brand of ["BAAN_KUNAPAP", "TARAVILLE"] as const) {
  const props = { brand, staff, owners: [], requestId: "test" };
  const render = () => renderToStaticMarkup(createElement(LeadForm, props));
  const intake = render();
  assert.equal((intake.match(/name="survey_consent"/g) ?? []).length, 1);
  const consentBox = intake.match(/<input[^>]*name="survey_consent"[^>]*>/)?.[0] ?? "";
  assert.ok(!/\brequired\b|\bchecked\b/.test(consentBox), "Survey consent is optional and never preselected");
  // Consent no longer gates the fields on screen (the old disabled fieldset is gone): answers stay editable in the survey step,
  // are saved only with consent, and the review step warns before dropping them.
  assert.doesNotMatch(intake, /<fieldset/);
  assert.match(intake, /<section hidden="" id="survey"[^>]*>.*name="survey_consent".*name="survey\.test"/, "Consent sits above the questions in the survey step");
  assert.ok(intake.includes("คำตอบจะบันทึกเฉพาะเมื่อลูกค้ายินยอม"));
  const followup = intake.match(/<input[^>]*name="intake_confirmed"[^>]*>/)?.[0] ?? "";
  assert.match(followup, /required=""/);
  const lead = { id: "lead", survey: {}, version: 1 } as Parameters<typeof LeadForm>[0]["lead"];
  const edit = renderToStaticMarkup(createElement(LeadForm, { ...props, lead, choice: true }));
  assert.match(edit, /name="survey.test"/);
  assert.doesNotMatch(edit, /name="survey_consent"/);
  const optedOut = renderToStaticMarkup(createElement(LeadForm, { ...props, lead, choice: false }));
  assert.doesNotMatch(optedOut, /name="survey.test"/);
}
console.log("PASS: survey consent is optional and explained on both intake forms, and editing rules are preserved");
// Client step transitions and the review-step discard warning depend on browser state and are not covered by this server render.
