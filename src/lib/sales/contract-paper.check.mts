import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { loadWith } from "../load-for-check.mjs";

const load = loadWith({ "@/components/confirm-dialog": { useConfirm: () => ({ confirm: async () => true, confirmDialog: null }) } });
const fees = load("lib/sales/design-fees.ts") as typeof import("./design-fees");
const contractPaper = load("lib/sales/contract-paper.ts") as typeof import("./contract-paper");
const schema = load("lib/sales/agreement-inputs.ts") as typeof import("./agreement-inputs");
const moneyText = load("app/(backoffice)/sales/documents/[id]/contract-money-text.ts") as typeof import("../../app/(backoffice)/sales/documents/[id]/contract-money-text");
const photoContent = load("app/(backoffice)/sales/documents/[id]/photo-contract-content.tsx") as typeof import("../../app/(backoffice)/sales/documents/[id]/photo-contract-content");
const agreementContent = load("app/(backoffice)/sales/documents/[id]/agreement-content.tsx") as typeof import("../../app/(backoffice)/sales/documents/[id]/agreement-content");
const { ContractWizard } = load("app/(backoffice)/sales/[id]/tasks/contract-wizard.tsx") as typeof import("../../app/(backoffice)/sales/[id]/tasks/contract-wizard");
const { startContract, changeQuotation, followCustomer, contractInput, contractProblems, contractSchedule, blanksBeforeLock } = load("lib/sales/contract-draft.ts") as typeof import("./contract-draft");
const { financialSchema } = load("lib/sales/financial-models.ts") as typeof import("./financial-models");
const { bkpWorkflow } = load("lib/sales/bkp-workflow.ts") as typeof import("./bkp-workflow");
const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const sale = { id: id(1), code: "BKP-TEST", brand: "BAAN_KUNAPAP" as const, lead_id: id(2), responsible_id: id(3), status: "draft" as const,
  version: 1, customer_name: "Case original", can_finance: true, project_id: null, unit_id: null, customer_id: id(4),
  responsible_name: "Synthetic owner", lead_owner_name: "Synthetic owner", can_edit: true, can_assign: false, transfer_date: null, handover_date: null, can_complete: false, permissions: {} };
const paper = { schema_version: 1 as const, customer_name: "Selected quote signer", customer_phone: "0000000001", customer_address: "Selected address",
  site_address: "Selected construction site", salesperson: "Synthetic proposer", manager: "", work_type: "รับสร้างบ้าน" as const, document_date: "2026-11-09", footnote: "" };
const quote = { id: id(5), kind: "quotation", state: "accepted", number: "TEST-Q1", revision: 1, version: 1, evidence_path: null,
  payload: { total_cents: "96000000", price_set: true, paper, house: { model: "Test house", stories: "1", bedrooms: "2", kitchens: "1", bathrooms: "1", usable_area: "53" } } };
const agreement = { is_settled: false, documents: [quote], instalments: [] };
const panels = { sale: { title: "แก้ราคาและแบบบ้าน", note: "Synthetic note", form: "Synthetic form" }, paid: { title: "เงินที่รับแล้ว", shut: { why: "Synthetic reason" } } };
type EditorProps = Parameters<typeof ContractWizard>[0];
const open = (props: Partial<EditorProps> = {}) => renderToStaticMarkup(createElement(ContractWizard, { sale, agreement, panels, action: async () => ({ error: "" }), ...props }));
const typedIn = (html: string, label: string) => Array.from(html.matchAll(/<(?:input|textarea)[^>]*aria-label="([^"]*)"/g)).filter(found => found[1].startsWith(label)).length;
const markup = open();
assert.equal((markup.match(/<form/g) ?? []).length, 1);
assert.ok(open({ agreement: { ...agreement, documents: [] } }).includes("ต้องมีใบเสนอราคาที่ระบุราคาและลูกค้ายอมรับก่อนเตรียมสัญญา"));
assert.equal((markup.match(/<article/g) ?? []).length, 4, "The printed pages are the form, with the annex open to type");
assert.ok(!markup.includes("ดูตัวอย่าง") && markup.includes("บันทึกร่างสัญญา"), "No preview screen: the button on the page saves it");
for (const value of ["Selected quote signer", "Selected construction site", "Selected address", "960,000.00", "ตามใบเสนอราคา TEST-Q1 ฉบับที่ 1"]) assert.ok(markup.includes(value), value);
assert.ok(!markup.includes("Case original"));
assert.doesNotMatch(markup, /(?:input|textarea)[^>]*name="(?:total_cents|contract_text)"/);
for (const [label, count] of [["ชื่องวด", 6], ["สัดส่วนงวด", 6], ["ความคืบหน้างวด", 5], ["ชื่อผู้ว่าจ้าง", 1], ["วันทำสัญญา", 1], ["พยานฝ่ายผู้ว่าจ้าง", 1], ["แบบบ้าน", 0]] as const) assert.equal(typedIn(markup, label), count, `${label} is typed once, however often it prints`);
assert.ok(markup.includes("30 วันปฏิทินนับจากวันที่ตรวจรับงานจริง"));
assert.ok(!markup.includes("รอตรวจต้นฉบับ") && !markup.includes("ข้อสัญญาที่ 1"), "New drafts start without project clauses");
assert.ok(markup.includes("ยังว่าง 7 ช่อง") && !markup.includes('aria-disabled="true"'), "What only locking needs is listed and does not stop the save");
const customer = { full_name: "Saved signer", phone: "0000000002", site_address: "Saved site" };
const schedule = [{ label: "Deposit", basis_points: 1000, progress_percent: null, work_description: "" }, { label: "Final", basis_points: 9000, progress_percent: 100, work_description: "Test work" }];
const input = { customer, start_date: "2026-11-09", schedule, additional_terms: "  Additional only  " };
assert.equal(schema.contractInputSchema.parse(input).additional_terms, "Additional only");
assert.equal(schema.contractInputSchema.safeParse({ ...input, additional_terms: "x".repeat(10001) }).success, false);
assert.equal(schema.contractInputSchema.safeParse({ ...input, contract_text: "Injected" }).success, false);
const draft = { id: id(6), kind: "contract", state: "draft", number: null, revision: 1, version: 1, parent_id: quote.id, evidence_path: null,
  payload: { ...quote.payload, customer, start_date: input.start_date, additional_terms: "Saved extra", contract_text: "SAVED STANDARD", schedule_input: schedule } };
const saved = open({ agreement: { ...agreement, documents: [quote, draft] }, draftId: draft.id });
assert.ok(saved.includes('value="Saved signer"') && saved.includes("Saved extra"));
assert.ok(!saved.includes("SAVED STANDARD"), "Editable draft drops the old company wording, historical print remains snapshotted");
assert.ok(!saved.includes("30 วันปฏิทินนับจากวันที่ตรวจรับงานจริง"), "Existing drafts do not silently acquire the new payment term");
const preview = renderToStaticMarkup(createElement(agreementContent.AgreementContent, { payload: { ...draft.payload,
  schedule: schedule.map((row, index) => ({ ...row, position: index, needs_acceptance: index > 0, gross_cents: "48000000", credit_cents: "0", net_cents: "48000000" })) } }));
assert.equal((preview.match(/<article/g) ?? []).length, 4);
assert.ok(preview.includes("Saved extra") && !preview.includes("<input") && !preview.includes("<textarea"));
const newPaper = { ...contractPaper.emptyContractPaper, signing_date: "2026-11-09", duration_days: "3",
  contractor_representative: "Test representative", extra_clauses: ["Extra <script>"], witness_1: "First witness", witness_2: "Second witness" };
assert.equal(contractPaper.contractEndDate("2026-11-09", "1"), "2026-11-09");
assert.equal(contractPaper.contractEndDate("2028-02-28", "3"), "2028-03-01");
assert.equal(contractPaper.contractEndDate("2026-11-09", "0"), "");
assert.ok(contractPaper.contractPaperMissing(newPaper).includes("ที่อยู่ผู้ว่าจ้าง"));
assert.ok(schema.contractInputSchema.safeParse({ ...input, start_date: "", contract_paper: newPaper }).success);
assert.equal(schema.contractInputSchema.safeParse({ ...input, start_date: "" }).success, false);
assert.equal(contractPaper.contractPaperSchema.safeParse({ ...newPaper, employer_national_id: "12" }).success, false);
assert.equal(contractPaper.contractAddendumSchema.safeParse({ date: "2026-11-09", extra_clauses: [], conditions: " ", notes: "" }).success, false);
const rows = schedule.map((row, position) => ({ ...row, position, needs_acceptance: position > 0, gross_cents: "48000000", credit_cents: "0", net_cents: "48000000" }));
const photo = (contract_paper: typeof newPaper) => renderToStaticMarkup(createElement(agreementContent.AgreementContent, {
  payload: { ...draft.payload, contract_paper, schedule: rows }, number: "BKP-C-TEST",
}));
const three = photo(newPaper);
const noticed = renderToStaticMarkup(createElement(photoContent.PhotoContractContent, {
  payload: { ...draft.payload, contract_paper: newPaper, schedule: rows }, notice: "SYNTHETIC STATUS NOTICE",
}));
const feeWording = (isFree: boolean) => renderToStaticMarkup(createElement(photoContent.PhotoContractContent, {
  payload: { ...draft.payload, contract_paper: { ...newPaper, payment_due_days: 30 }, schedule: rows, design_fee_separate: true, ...(isFree && { design_fee_free: true }) } }));
assert.equal(feeWording(true).split(fees.freeDesignText as string).length - 1, 2, "A free design reads so in clause 2.1 and the payment summary");
assert.doesNotMatch(feeWording(true), /ค่าออกแบบชำระแยก/);
assert.ok(!feeWording(false).includes(fees.freeDesignText as string) && feeWording(false).includes("ค่าออกแบบชำระแยก"));
assert.ok(feeWording(true).includes("ทั้งนี้งวดมัดจำเป็นไปตามเงื่อนไขของรายการนั้น"), "A free design has no design fee terms to point to");
assert.ok(feeWording(false).includes("ทั้งนี้งวดมัดจำและค่าออกแบบเป็นไปตามเงื่อนไขของรายการนั้น"));
assert.equal((noticed.match(/SYNTHETIC STATUS NOTICE/g) ?? []).length, 3, "Document state remains visible on every standalone contract sheet");
assert.equal((three.match(/<article/g) ?? []).length, 3);
for (const text of ["รอตรวจข้อความบริษัท", "BKP-C-TEST", "First witness", "Second witness", "Extra &lt;script&gt;", "วันที่ชำระ", "สัดส่วนค่าจ้าง (% เงิน)", "% งาน"]) assert.ok(three.includes(text), text);
assert.match(three, /<ol[^>]*start="15"><li>Extra &lt;script&gt;/, "A contract issued with company text keeps its original clauses");
const current = renderToStaticMarkup(createElement(agreementContent.AgreementContent, { payload: { ...draft.payload, contract_text: undefined, contract_paper: newPaper, schedule: rows } }));
assert.match(current, /<h4>ข้อสัญญา<\/h4><p[^>]*><strong>ข้อสัญญาที่ 1<\/strong> Extra &lt;script&gt;/);
assert.doesNotMatch(current, /มาตรฐาน|รอตรวจข้อความบริษัท/);
assert.ok(contractPaper.contractPaperMissing({ ...newPaper, extra_clauses: [] }).includes(contractPaper.missingClause));
assert.ok(!contractPaper.contractPaperMissing(newPaper).includes(contractPaper.missingClause));
assert.equal((three.match(/aria-label="เว้นไว้เขียนบนกระดาษ"><\/td>/g) ?? []).length, 2);
const table = three.split("<table")[1].split("</table>")[0];
assert.equal((table.match(/scope="col"/g) ?? []).length, 5, "Schedule matches the five-column photo");
assert.ok(three.indexOf("หักเครดิตค่าออกแบบที่รับชำระแล้ว") > three.indexOf("</table>"), "Credit remains distinct beneath the gross schedule");
assert.ok(three.includes("ยอดชำระเพิ่มรวม 960,000.00 บาท"));
assert.ok(three.indexOf("ข้อ 1.") < three.indexOf("ข้อ 2."));
assert.ok(three.indexOf("SAVED STANDARD") > three.indexOf('aria-label="สัญญา หน้า 2"'), "Standard text is retained on the continuation section");
assert.equal((three.match(/ลงชื่อ ____________________/g) ?? []).length, 8, "Four blank signatures on contract and schedule");
const termPreview = photo({ ...newPaper, payment_due_days: 30 });
assert.match(termPreview, /30 วันปฏิทินนับจากวันที่ตรวจรับงานจริง/);
assert.doesNotMatch(three, /30 วันปฏิทิน/);
const four = photo({ ...newPaper, conditions: "Conditions only on annex", notes: "Separate note" });
assert.equal((four.match(/<article/g) ?? []).length, 4);
assert.match(four.split('aria-label="สัญญา หน้า 4"')[1], /Conditions only on annex.*Separate note/);
const addendum = renderToStaticMarkup(createElement(agreementContent.AgreementContent, { payload: { ...draft.payload, contract_number: "BKP-C-TEST",
  text_addendum: { date: "2026-11-09", extra_clauses: ["Text only"], conditions: "", notes: "Test note" } } }));
assert.match(addendum, /BKP-C-TEST.*Text only.*Test note/);
assert.doesNotMatch(addendum, /<table|<input/);
for (const [cents, text] of [["0", "ศูนย์บาทถ้วน"], ["100", "หนึ่งบาทถ้วน"], ["1100", "สิบเอ็ดบาทถ้วน"],
  ["10100", "หนึ่งร้อยเอ็ดบาทถ้วน"], ["230000000", "สองล้านสามแสนบาทถ้วน"], ["100000100", "หนึ่งล้านเอ็ดบาทถ้วน"],
  ["200000001", "สองล้านบาทหนึ่งสตางค์"], ["21", "ยี่สิบเอ็ดสตางค์"], ["10050", "หนึ่งร้อยบาทห้าสิบสตางค์"]]) {
  assert.equal(moneyText.contractMoneyText(cents), text);
}

const owner = { ...sale, customer_snapshot: { full_name: "Case original", nickname: "", phone: "", address: "", salesperson: "", id_card_no: "1-1017-00230-70-8" } };
const terms = { ...quote, payload: { ...quote.payload, exclusions: ["No fence", "No landscaping"] } }, company = { contractor_name: "Synthetic company" };
const fresh = startContract(owner, terms, undefined, company);
assert.equal(fresh.paper.employer_national_id, "1101700230708", "A new contract takes the ID card from the customer's record");
assert.equal(startContract({ ...owner, customer_snapshot: { ...owner.customer_snapshot, id_card_no: "12345" } }, terms).paper.employer_national_id, "", "An unfinished number is left for the person to type");
assert.equal(fresh.paper.conditions, "1. No fence\n2. No landscaping");
const reopened = startContract(owner, terms, { ...draft, payload: { ...draft.payload, contract_paper: newPaper } }, company);
// A correction to the customer's record after the quotation wins over what the quotation printed (ADR 0096 decision 10).
const record = { ...owner.customer_snapshot, full_name: "Name", phone: "081", address: "Old address" };
const printed = { ...terms, customer_snapshot: record, payload: { ...terms.payload, paper: { ...paper, customer_name: "Printed name", customer_phone: "082", customer_address: "Printed address" } } };
const asPrinted = startContract({ ...owner, customer_snapshot: record }, printed);
assert.deepEqual([asPrinted.customer.full_name, asPrinted.customer.phone, asPrinted.paper.employer_address], ["Printed name", "082", "Printed address"]);
const corrected = startContract({ ...owner, customer_snapshot: { ...record, address: "New address" } }, printed);
assert.deepEqual([corrected.customer.full_name, corrected.customer.phone, corrected.paper.employer_address], ["Printed name", "082", "New address"]);
const { newerCustomer } = load("lib/sales/paper-customer.ts") as typeof import("./paper-customer");
const kept = { ...draft, customer_snapshot: record, payload: { ...draft.payload, customer_recorded: true } };
const change = newerCustomer({ customer_snapshot: { ...record, phone: "099", address: " " } }, kept);
assert.deepEqual(JSON.parse(JSON.stringify(change)), { phone: "099" }, "Only what was corrected, and an emptied value is not a correction");
assert.equal(followCustomer(asPrinted, change).customer.phone, "099"); assert.equal(followCustomer(asPrinted, change).customer.full_name, "Printed name");
assert.equal(Object.keys(newerCustomer({ customer_snapshot: record }, { ...kept, customer_snapshot: { ...record, address: "" } })).length, 0, "An address left out of the draft is not a correction");
assert.equal(Object.keys(newerCustomer({ customer_snapshot: { ...record, phone: "099" } }, { ...kept, payload: draft.payload })).length, 0, "A draft from before that rule never wrote to the record");
assert.ok(reopened.paper.employer_national_id === "" && reopened.paper.conditions === "" && reopened.paper.contractor_name === "", "A saved draft is never refilled");
const newer = { ...terms, id: id(7), revision: 2, payload: { ...terms.payload, exclusions: ["No pool"], paper: { ...paper, customer_name: "Second signer", site_address: "Second site" } } };
const moved = changeQuotation({ ...fresh, customer: { ...fresh.customer, site_address: "Typed site" } }, owner, terms, newer, false);
assert.deepEqual([moved.customer.full_name, moved.customer.site_address, moved.paper.conditions], ["Second signer", "Typed site", "1. No pool"], "Another quotation brings its own values and keeps what was typed");
assert.equal(changeQuotation(fresh, owner, terms, newer, true).paper.conditions, fresh.paper.conditions);
const total = "96000000", ids = (value: typeof fresh, credit = "0") => Array.from(contractProblems(value, total, credit), problem => problem.id);
assert.deepEqual(ids(fresh), []);
assert.equal(schema.contractInputSchema.safeParse(contractInput(fresh)).success, true, "What the page accepts, the server accepts");
const row = (at: number, patch: object) => ({ ...fresh, rows: fresh.rows.map((kept, index) => index === at ? { ...kept, ...patch } : kept) });
assert.deepEqual(ids(row(1, { label: " " })), ["contract-label-1"]);
assert.deepEqual(ids(row(2, { progress: "10" })), ["contract-progress-2"], "Progress never goes back");
assert.deepEqual(ids(row(3, { percent: "17" })), ["contract-percent-5"], "The shares add up to 100");
assert.deepEqual(ids(row(3, { percent: "x" })), ["contract-percent-3"]);
assert.deepEqual(ids(fresh, "96000001"), ["contract-percent-5"], "The design fee received is not more than the price");
assert.deepEqual(ids({ ...fresh, customer: { full_name: "", phone: "", site_address: "" }, paper: { ...fresh.paper, employer_national_id: "12", duration_days: "0" } }), ["full_name", "employer_national_id", "phone", "site_address", "duration_days"].map(name => `contract-${name}`));
assert.deepEqual(Array.from(contractSchedule(fresh, total, "1200000"), line => line.net_cents), ["9600000", "17280000", "17280000", "17280000", "17280000", "16080000"], "The credit comes off the last instalment");
assert.equal(contractSchedule(row(3, { percent: "17" }), total, "0")[3].gross_cents, "16320000", "Before the shares add up, each row shows its own");
const withClause = (clauses: string[]) => Array.from(blanksBeforeLock({ ...fresh, startDate: "", paper: { ...newPaper, extra_clauses: clauses } }), blank => blank.id);
assert.deepEqual(withClause(["Done", "รอตรวจต้นฉบับ"]).slice(-2), ["contract-clause-1", "contract-start_date"], "A clause still to be checked is the one it goes to");
assert.ok(withClause([]).includes("contract-add-clauses"));
console.log("PASS: contract rules, what a new draft starts from and what another quotation changes");

const finance = financialSchema.parse({ case_id: sale.id, version: 1, issuer_ready: true, can_change_design: true, design_plan: null, pending: [], payments: [], documents: [] });
assert.equal(bkpWorkflow(finance, { ...agreement, documents: [] }).selected, "design");
assert.equal(bkpWorkflow(finance, agreement).selected, "contract", "Accepted quote advances even without design collection");
assert.equal(bkpWorkflow(finance, agreement).done.fees, false);
assert.equal(bkpWorkflow(finance, agreement, "fees").selected, "fees", "User can inspect unpaid earlier stages");
assert.equal(bkpWorkflow(finance, agreement, "unknown").selected, "contract");
console.log("PASS: photo contract drafts, optional appendix, four signatures, blank payment dates, addendum and legacy rendering");
