import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { loadWith } from "../load-for-check.mjs";

const require = createRequire(import.meta.url);
function load(relative: string, imports: Record<string, unknown> = {}) {
  const exports: Record<string, unknown> = {};
  const source = readFileSync(new URL(relative, import.meta.url), "utf8");
  runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText,
    { exports, require: (name: string) => imports[name] ?? require(name) });
  return exports;
}
const { quotationInputSchema, quotationPaperSchema } = load("./agreement-inputs.ts", { "./contract-paper": load("./contract-paper.ts") }) as typeof import("./agreement-inputs");
const paper = { schema_version: 1, customer_name: "Synthetic customer", customer_phone: "0000000000", customer_address: "Customer address",
  site_address: "Different construction site", salesperson: "Synthetic salesperson", manager: "", work_type: "รับสร้างบ้าน", document_date: "2026-11-08", footnote: "Synthetic note" };
assert.equal(quotationPaperSchema.safeParse(paper).success, true);
for (const patch of [{ customer_name: " " }, { document_date: "2026-02-30" }, { work_type: "unknown" }, { manager: "x".repeat(201) }, { extra: "unexpected" }]) {
  assert.equal(quotationPaperSchema.safeParse({ ...paper, ...patch }).success, false);
}
const house = { model: "Synthetic model", stories: "1", bedrooms: "2", kitchens: "1", bathrooms: "1", usable_area: "85.5" };
const input = { house, total_cents: "12345", spec_rows: [], exclusions: [] };
assert.equal(quotationInputSchema.safeParse(input).success, true, "Old no-paper input remains valid");
assert.equal(quotationInputSchema.parse({ ...input, paper }).paper?.site_address, paper.site_address);
const { QuotationContent } = loadWith()("app/(backoffice)/sales/documents/[id]/quotation-content.tsx") as typeof import("../../app/(backoffice)/sales/documents/[id]/quotation-content");
const payload = quotationInputSchema.parse({ ...input, paper, spec_rows: [{ item: "<script>", detail: "Synthetic scope", note: "" }], exclusions: ["Synthetic condition"] });
const html = renderToStaticMarkup(createElement(QuotationContent, { payload: { ...payload, total_cents: "12345" }, date: "2026-11-08" }));
for (const text of ["ประเภทงาน", "รับสร้างบ้าน", "แบบบ้าน", "123.45", "Synthetic salesperson", "ผู้จัดการ", "ผู้เสนอราคา", "Synthetic note", "Synthetic condition"]) assert.ok(html.includes(text), text);
assert.ok(html.includes("&lt;script&gt;"));
const feeLine = (free: boolean) => renderToStaticMarkup(createElement(QuotationContent, { payload: { ...payload, total_cents: "12345", design_fee_separate: true, design_fee_free: free }, date: "2026-11-08" }));
assert.ok(feeLine(true).includes("ออกแบบให้โดยไม่คิดค่าใช้จ่าย") && !feeLine(true).includes("ค่าออกแบบเรียกเก็บแยก"));
assert.ok(feeLine(false).includes("ค่าออกแบบเรียกเก็บแยก"));
assert.ok(!html.includes("ผู้ว่าจ้าง"), "Quotation uses manager/proposer signatures, not contract signatures");
assert.match(html, /<p>\(\s+\)<\/p><p>ผู้จัดการ<\/p>/, "Without a manager the line stays empty, no name is made up");
console.log("PASS: paper validation, legacy compatibility, quotation fields/signatures and escaped print content");

const loadReal = loadWith({ "@/components/confirm-dialog": { useConfirm: () => ({ confirm: async () => true, confirmDialog: null }) },
  "next/image": { default: (props: Record<string, unknown>) => createElement("img", props) } });
const pages = loadReal("app/(backoffice)/sales/documents/[id]/quotation-pages.tsx") as typeof import("../../app/(backoffice)/sales/documents/[id]/quotation-pages");
const { ActionForm } = loadReal("app/(backoffice)/walkin/action-form.tsx") as typeof import("../../app/(backoffice)/walkin/action-form");
const lockForm: Parameters<typeof ActionForm>[0] = { action: async () => ({ error: "" }), children: "Preview", label: "ล็อกและออกเลขสัญญา",
  secondaryAction: { label: "กลับไปแก้ร่าง", href: "/sales/case?task=edit-contract&row=draft" } };
const lockActions = renderToStaticMarkup(createElement(ActionForm, lockForm));
assert.match(lockActions, /<div[^>]*><a[^>]*href="\/sales\/case\?task=edit-contract&amp;row=draft"[^>]*><svg[^>]*>.*?<\/svg>กลับไปแก้ร่าง<\/a><button[^>]*type="submit"[^>]*>ล็อกและออกเลขสัญญา<\/button><\/div>/,
  "Draft navigation is a link in the same footer as the lock submit");

const { startQuotation, quotationInput, quotationProblems } = loadReal("lib/sales/quotation-draft.ts") as typeof import("./quotation-draft");
const { QuotationEditor } = loadReal("app/(backoffice)/sales/[id]/tasks/quotation-editor.tsx") as typeof import("../../app/(backoffice)/sales/[id]/tasks/quotation-editor");
const sale = { id: "case", code: "BKP-TEST", brand: "BAAN_KUNAPAP" as const, lead_id: "lead", responsible_id: "staff", status: "draft" as const,
  version: 1, customer_name: "Synthetic customer", can_finance: true, project_id: null, unit_id: null, customer_id: "customer",
  responsible_name: "Synthetic proposer", lead_owner_name: "Synthetic owner", can_edit: true, can_assign: false, transfer_date: null, handover_date: null, can_complete: false, permissions: {},
  customer_snapshot: { full_name: "Synthetic customer", phone: "0000000000", address: "Customer address", nickname: "", salesperson: "" }, house_brief: house };
const agreementOf = (saved: object) => ({ is_settled: false, instalments: [], documents: [{ id: "quote", kind: "quotation", state: "offered", number: null, revision: 1, version: 1, evidence_path: null, payload: saved }] });
const shut = { title: "ค่าออกแบบ", shut: { why: "Synthetic reason" } };
type EditorProps = Parameters<typeof QuotationEditor>[0];
const open = (props: Partial<EditorProps> = {}) => renderToStaticMarkup(createElement(QuotationEditor, { sale, agreement: null, issuerName: "Synthetic issuer", panels: { deal: shut }, action: async () => ({ error: "" }), ...props }));
const areaValue = (markup: string) => markup.match(/<input[^>]*id="quote-usable_area"[^>]*>/)?.[0].match(/value="([^"]*)"/)?.[1];
const editor = open();
assert.equal(areaValue(editor), "85.5", "House brief remains the fallback without design area");
assert.equal(areaValue(open({ designArea: "175.500" })), "175.5", "Design area overrides the initial house brief");
const revised = open({ designArea: "175.5", agreement: agreementOf({ house: { ...house, usable_area: "180" } }) });
assert.equal(areaValue(revised), "180", "Existing quotation area is preserved when revising");
assert.ok(revised.includes("เริ่มจากฉบับที่ 1") && revised.includes("ใช้ค่านี้"), "A newer house brief is offered, not applied");
assert.equal((editor.match(/<form/g) ?? []).length, 1, "Only one editable form");
assert.equal((editor.match(/<article/g) ?? []).length, 3, "The three printed pages are the form");
assert.equal((editor.match(/aria-label="รายการที่ /g) ?? []).length, 18, "All material rows remain editable");
for (const label of ["ผู้จัดการ", "ฝ่ายขาย / ผู้เสนอราคา", "สถานที่ก่อสร้าง", "แบบบ้าน", "ราคาก่อสร้าง (บาท)", "รายละเอียดขอบเขตงานเพิ่มเติม", "หมายเหตุท้ายใบเสนอราคา"]) assert.equal(Array.from(editor.matchAll(/<(?:input|textarea)[^>]*aria-label="([^"]*)"/g)).filter(found => found[1] === label).length, 1, `${label} is typed in one place`);
assert.ok(!editor.includes("ดูตัวอย่าง") && editor.includes("บันทึกเป็นฉบับใหม่"), "No preview screen: the button on the page saves it");
assert.match(editor, /aria-disabled="true"[^>]*>บันทึกเป็นฉบับใหม่/);
assert.ok(editor.includes("ยังว่าง 1 ช่อง") && editor.includes("ใส่ราคามากกว่า 0"), "A new quotation lacks only its price");
console.log("PASS: the quotation is typed on its own three pages, once per value, with what is missing beside it");

const start = startQuotation(sale, undefined, null), problemIds = (draft: typeof start) => Array.from(quotationProblems(draft), problem => problem.id);
const ready = { ...start, price: "1,250,000.50" };
assert.deepEqual(problemIds(ready), []);
assert.equal(quotationInput(ready).total_cents, "125000050");
assert.equal(quotationInputSchema.safeParse(quotationInput(ready)).success, true, "What the page accepts, the server accepts");
assert.equal(quotationInput({ ...ready, isUnpriced: true }).total_cents, null);
assert.deepEqual(problemIds({ ...ready, isUnpriced: true, price: "" }), [], "An estimate needs no price");
const wrong = { ...ready, price: "0", house: { ...ready.house, model: " ", stories: "0", bedrooms: "1.5", usable_area: "85.1234" }, specs: [{ item: "", detail: "", note: "" }], exclusions: [""], paper: { ...ready.paper, customer_name: "", document_date: "" } };
assert.deepEqual(problemIds(wrong), ["document_date", "customer_name", "model", "stories", "bedrooms", "usable_area", "price", "item-0", "exclusion-0"].map(id => `quote-${id}`), "Problems follow the order of the paper");
const inclusive = { house, total_cents: "100000", design_fee_separate: false };
assert.equal(startQuotation(sale, inclusive).price, "", "A price that included the design fee is not carried over");
assert.equal(startQuotation(sale, { ...inclusive, design_fee_separate: true }).price, "1000.00");
assert.equal(startQuotation(sale, { ...inclusive, price_set: false }).isUnpriced, true);
const named = { ...inclusive, description: "Synthetic house", house: { ...start.house, model: "Synthetic house" } } as Parameters<typeof startQuotation>[1];
assert.equal(startQuotation(sale, named).description, "", "A saved description that is only the model's name was filled in for the person, so it is not carried over");
assert.equal(startQuotation(sale, { ...named!, description: "Extra room" }).description, "Extra room");
console.log("PASS: quotation rules, prices and what a new edition starts from");

const sample = JSON.parse(readFileSync(new URL("../../../scripts/fixtures/quotation-photo-sample.json", import.meta.url), "utf8"));
const photoInput = quotationInputSchema.parse(sample);
const photo = renderToStaticMarkup(createElement(pages.QuotationPages, { payload: { ...photoInput, total_cents: photoInput.total_cents ?? "0" }, date: photoInput.paper!.document_date, issuerName: "Synthetic issuer" }));
assert.equal((photo.match(/<article/g) ?? []).length, 3, "Sample uses three sheets");
assert.equal((photo.match(/aria-label="ข้อมูลลูกค้า"/g) ?? []).length, 3, "Customer context repeats on each sheet");
assert.equal((photo.match(/<tbody>/g) ?? []).length, 2);
assert.equal((photo.match(/scope="row"/g) ?? []).length, 18, "All rows appear once across both material pages");
assert.equal((photo.match(/<li>/g) ?? []).length, 12, "All conditions preserved");
for (const value of ["960,000.00", "53", "2569", "Synthetic issuer", "หน้า 3 / 3", "PHILIPS"]) assert.ok(photo.includes(value), value);
assert.ok(photo.indexOf("เงื่อนไขเพิ่มเติม") > photo.indexOf('aria-label="ใบเสนอราคา หน้า 3"'));
assert.equal((photo.match(/ผู้จัดการ<\/p>/g) ?? []).length, 1, "Signatures only on final sheet");
console.log("PASS: photo sample schema, three-page layout, repeated headers, 18 rows and 12 conditions");
