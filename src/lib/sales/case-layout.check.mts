import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { loadWith } from "../load-for-check.mjs";

const require = createRequire(import.meta.url);
function load(path: string, imports: Record<string, unknown> = {}) {
  const exports: Record<string, unknown> = {};
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText,
    { exports, require: (name: string) => imports[name] ?? require(name) });
  return exports;
}
const money = load("./money.ts");
const models = load("./models.ts");
const tasks = load("./tasks.ts", { "./document-rules": load("./document-rules.ts") });
const css = { default: {} };
const utils = load("../utils.ts");
const ui = (file: string, imports: Record<string, unknown> = {}) => load(`../../components/${file}`, { "@/lib/utils": utils, ...imports });
// Drawer shells are stubbed to their trigger: the case pages render only the trigger; the task forms inside have their own checks.
const drawerStubs = { "@/components/drawer": { Drawer: ({ trigger }: { trigger: unknown }) => trigger }, "@/components/ui/button": ui("ui/button.tsx") };
const taskStubs = new Proxy({}, { get: () => () => null });
const components = { "@/components/facts": ui("facts.tsx"), "@/components/panel": ui("panel.tsx"), "@/components/notice": ui("notice.tsx"), "@/lib/utils": utils,
  "@/components/page-header": ui("page-header.tsx"), "@/components/status": ui("status.tsx"), "@/components/ui/button": ui("ui/button.tsx"),
};
const fields = { "@/components/ui/field": ui("ui/field.tsx", { "@/components/ui/label": ui("ui/label.tsx"), "@/components/ui/separator": ui("ui/separator.tsx") }), "@/components/ui/input": ui("ui/input.tsx"), "@/components/ui/textarea": ui("ui/textarea.tsx"),
  "@/components/ui/native-select": ui("ui/native-select.tsx"), "@/components/check-row": ui("check-row.tsx") };
const link = { default: ({ children, prefetch: _prefetch, ...props }: Record<string, unknown>) => { void _prefetch; return createElement("a", props, children as string); } };
// The pages below are loaded with everything they import; only the drawers are stubbed.
const page = loadWith({ "@/components/drawer": drawerStubs["@/components/drawer"], "./tasks/money-tasks": taskStubs, "./tasks/confirm-payment-task": taskStubs, "./tasks/exception-tasks": taskStubs, "./tasks/document-tasks": taskStubs });
const { CaseHeader } = page("app/(backoffice)/sales/[id]/case-header.tsx") as typeof import("../../app/(backoffice)/sales/[id]/case-header");
const { manageItems, cancelProjectOpener } = page("app/(backoffice)/sales/[id]/manage-menu.ts") as typeof import("../../app/(backoffice)/sales/[id]/manage-menu");
const { StageNextStep } = page("app/(backoffice)/sales/[id]/stage-next-step.tsx") as typeof import("../../app/(backoffice)/sales/[id]/stage-next-step");
const { StageBar } = page("app/(backoffice)/sales/[id]/stage-bar.tsx") as typeof import("../../app/(backoffice)/sales/[id]/stage-bar");
const { BkpHandoverSection } = page("app/(backoffice)/sales/[id]/bkp-handover-section.tsx") as typeof import("../../app/(backoffice)/sales/[id]/bkp-handover-section");
const { BkpMoneySection } = page("app/(backoffice)/sales/[id]/bkp-money-section.tsx") as typeof import("../../app/(backoffice)/sales/[id]/bkp-money-section");
const { OverviewSection } = page("app/(backoffice)/sales/[id]/summary-sections.tsx") as typeof import("../../app/(backoffice)/sales/[id]/summary-sections");
const { TaravilleStage } = page("app/(backoffice)/sales/[id]/taraville-stage.tsx") as typeof import("../../app/(backoffice)/sales/[id]/taraville-stage");
const { QuotationSection } = page("app/(backoffice)/sales/[id]/quotation-section.tsx") as typeof import("../../app/(backoffice)/sales/[id]/quotation-section");
const { projectSteps } = page("lib/sales/case-progress.ts") as typeof import("./case-progress");
const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const sale = { id: id(1), code: "BKP-TEST", brand: "BAAN_KUNAPAP" as const, lead_id: id(2), responsible_id: id(3), status: "draft" as const,
  version: 1, customer_name: "Synthetic customer", can_finance: true, project_id: null, unit_id: null, customer_id: id(4),
  responsible_name: "Synthetic owner", lead_owner_name: "Synthetic owner", can_edit: true, can_assign: false, transfer_date: null, handover_date: null, can_complete: false, permissions: {} };
const { TaskHeader, focusedDocumentTasks, usesFocusedTaskHeader } = load("../../app/(backoffice)/sales/[id]/tasks/task-header.tsx", {
  "next/link": link, "../../sales.module.css": css, "./task-header.module.css": css, ...components,
  "@/lib/sales/models": models, "@/lib/sales/tasks": tasks, "@/lib/sales/case-progress": load("./case-progress.ts"),
  "./task-header-styles": load("../../app/(backoffice)/sales/[id]/tasks/task-header-styles.ts"),
}) as typeof import("../../app/(backoffice)/sales/[id]/tasks/task-header");
const taskHeader = renderToStaticMarkup(createElement(TaskHeader, { sale, title: "ออกใบแจ้งชำระ", backTab: "money", backLabel: "กลับการเงิน" }));
assert.equal((taskHeader.match(/<h1/g) ?? []).length, 1);
assert.ok(taskHeader.includes("BKP-TEST · Synthetic customer") && taskHeader.includes("?tab=money") && taskHeader.includes("?tab=overview"));
for (const name of ["issue-quotation", "prepare-contract", "edit-contract", "lock-contract", "unlock-contract", "sign-contract", "acceptance", "issue-invoice", "confirm-payment"] as const) {
  assert.ok(focusedDocumentTasks.includes(name), `${name} uses the focused task layout`);
}
assert.ok(!focusedDocumentTasks.includes("accept-quotation"), "Quotation acceptance retains the full checklist");
for (const name of ["design", "assign", "cancel-design-invoice"] as const) {
  assert.equal(usesFocusedTaskHeader(name, true), true, `${name} shares the BKP task header`);
  assert.equal(usesFocusedTaskHeader(name, false), false, "Taraville task layout remains unchanged");
}
// Corrections, refunds and closing stand beside a document for both companies (ADR 0096, phase 7).
for (const name of ["fix-receipt", "cancel-invoice", "withdraw-payment", "amend", "close", "change-unit", "release", "request-refund", "decide-refund", "pay-refund"] as const) {
  for (const isBkp of [true, false]) assert.equal(usesFocusedTaskHeader(name, isBkp), true, `${name} uses the header of the documents`);
}
assert.equal(usesFocusedTaskHeader("accept-quotation", true), false);
const navigation = createElement("nav", { "aria-label": "Case sections" }, "TEST TABS");
const header = renderToStaticMarkup(createElement(CaseHeader, { sale, house: "TEST HOUSE", navigation, showProgress: false }));
assert.match(header, /<h1[^>]*>Synthetic customer<\/h1>.*BKP-TEST.*TEST HOUSE.*TEST TABS/, "Customer first, then the code and house, then the stages");
assert.doesNotMatch(header, /aria-label="สถานะงาน"|จัดการโครงการ/, "No menu for a reader with no rare action");
const rare = (name: import("./tasks").TaskName, row?: string): import("./tasks").Task => ({ name, label: name === "close" ? "ปิดงานตามข้อตกลง" : name, group: "exception", row });
const menu = manageItems(sale, [rare("close"), rare("assign"), rare("request-refund"), rare("amend", id(7)), rare("edit-case")]);
assert.deepEqual(menu.map(item => item.label).join("|"), "แก้ข้อมูลการขาย|เปลี่ยนผู้รับผิดชอบ|ขอคืนเงิน|ปิดงานตามข้อตกลง", "Rare actions in a fixed order, ending the work last; a task of one row stays with its row");
assert.ok(menu.every(item => !!item.isDanger === (item.label === "ปิดงานตามข้อตกลง")), "Only the action that ends the work is red");
assert.match(menu.at(-1)!.href!, /task=close/);
const project = { id: id(8) } as import("../walkin/models").Project;
assert.equal(manageItems(sale, [], project).at(-1)?.opens, cancelProjectOpener, "Cancelling the project opens its dialog");
const unreadable = manageItems(sale, [], null).at(-1)!;
assert.ok(unreadable.note?.includes("โหลดข้อมูลไม่ได้") && !unreadable.opens && !unreadable.href, "A project that could not be read is named, not offered");
assert.equal(manageItems(sale, [], undefined).length, 0, "A reader who may not cancel sees nothing");
const bar = renderToStaticMarkup(createElement(StageBar, { caseId: sale.id, brand: "TARAVILLE", current: 4, selected: "down", notes: { down: "3/12 งวด", transfer: "NOT YET" }, documentCount: 5, waiting: 1 }));
assert.equal((bar.match(/<a /g) ?? []).length, 8, "Six stages, money and documents");
assert.match(bar, /aria-current="page"[^>]*data-state="now".*3\/12 งวด.*ผ่อนดาวน์/);
assert.ok(bar.includes("รอลูกค้าจ่าย 1 ใบ") && bar.includes("5 ฉบับ") && !bar.includes("NOT YET"), "A stage that is not reached shows no count");
const blocked = (kind?: "wait") => renderToStaticMarkup(createElement(StageNextStep, { caseId: sale.id, brand: "TARAVILLE", waitingSince: null, isExecutive: true,
  step: { title: "รอบ้านสร้างเสร็จก่อนโอน", tab: "transfer", allowed: false, kind } }));
assert.match(blocked(), /ยังไม่มีสิทธิ์/);
assert.doesNotMatch(blocked("wait"), /สิทธิ์|<a /);
const handedOver = (current: number) => renderToStaticMarkup(createElement(StageBar, { caseId: sale.id, brand: "BAAN_KUNAPAP", current, selected: "money", documentCount: 0, isHandedOver: true }));
assert.match(handedOver(4), /ส่งมอบแล้ว/, "handed over with money owed");
assert.doesNotMatch(handedOver(4), /ยังไม่ถึง/);
assert.doesNotMatch(handedOver(6), /ส่งมอบแล้ว/, "a closed project reads done");
assert.equal((renderToStaticMarkup(createElement(StageBar, { caseId: sale.id, brand: "BAAN_KUNAPAP", current: -1, selected: "overview", documentCount: 0 })).match(/ยังไม่ถึง/g) ?? []).length, 6, "A cancelled project claims no finished stage");
const data = { sale, tasks: [], work: [], closeout: null, refunds: [], agreement: { is_settled: false, documents: [], instalments: [] },
  summary: { net: null, received: "350000", outstanding: null }, finance: { case_id: sale.id, version: 1, issuer_ready: true, can_change_design: false,
    design_plan: null, design_bills: [], design_legacy_received_cents: "0", design_legacy_has_payments: false,
    pending: [{ id: id(5), kind: "design_fee" as const, amount_cents: "500000", method: "cash" as const, paid_date: "2026-11-09", payer_name: "Synthetic payer", description: "Synthetic pending", proof_path: null }],
    payments: [], documents: [{ id: id(6), kind: "receipt", number: "TEST-R1", state: "issued", document_date: "2026-11-09", amount_cents: "350000" }] } };
const moneyHtml = renderToStaticMarkup(createElement(BkpMoneySection, { data, staffId: id(3), isExecutive: false }));
assert.ok(moneyHtml.indexOf('id="pending"') < moneyHtml.indexOf('id="schedule"'), "Pending precedes the schedule after the workspace heading");
assert.doesNotMatch(moneyHtml, /tab=design#pending/);
assert.match(moneyHtml, /Synthetic payer/);
const nav = page("lib/sales/case-navigation.ts") as typeof import("./case-navigation");
const bkpTabs = nav.caseTabs.BAAN_KUNAPAP, trvTabs = nav.caseTabs.TARAVILLE;
assert.equal(nav.resolveCaseTab(bkpTabs), "overview");
assert.equal(nav.resolveCaseTab(bkpTabs, "customer"), "overview");
assert.equal(nav.resolveCaseTab(bkpTabs, "overview", "intake"), "overview");
assert.equal(nav.resolveCaseTab(bkpTabs, "overview", "fees"), "money");
assert.equal(nav.resolveCaseTab(bkpTabs, "overview", "contract"), "contract");
assert.equal(nav.resolveCaseTab(["overview"], "overview", "contract"), "overview");
assert.equal(nav.resolveCaseTab(["overview"], "contract"), "overview");
assert.equal(nav.resolveCaseTab(trvTabs, "transfer"), "transfer");
assert.equal(nav.resolveCaseTab(trvTabs, "quotation"), "overview", "A tab of the other brand opens the first one");
assert.equal(nav.taskReturnTab("edit-case", true), "overview");
assert.equal(nav.taskReturnTab("confirm-payment", true), "money");
assert.equal(nav.taskReturnTab("contract-addendum", true), "contract");
assert.equal(nav.taskReturnTab("booking-summary", false), "summary");
for (const [brand, tabs] of Object.entries(nav.stageTabs)) assert.equal(tabs.length, projectSteps(brand as "TARAVILLE").length, "One tab for every stage");
// Links people kept: this list never gets shorter.
for (const [anchor, tab] of Object.entries({ summary: "summary", booking: "booking", "sale-contract": "sale-contract", "down-payments": "down", "down-plan": "down", transfer: "transfer" })) {
  assert.equal(nav.movedCards[anchor], tab, `#${anchor} of the old shared tab still opens its card`);
  assert.ok(trvTabs.includes(nav.movedCards[anchor]), `${tab} is a tab of the project page`);
}
assert.equal((moneyHtml.match(/id="design-fees"/g) ?? []).length, 1);
assert.ok(!moneyHtml.includes("ความต้องการบ้าน"));
assert.ok(moneyHtml.includes("TEST-R1"), "Receipts are listed");
assert.doesNotMatch(moneyHtml, /task=prepare-payment/, "No unavailable write action");
const empty = renderToStaticMarkup(createElement(BkpMoneySection, { data: { ...data, finance: { ...data.finance, pending: [] } }, staffId: id(3), isExecutive: false }));
assert.doesNotMatch(empty, /id="pending"/, "Nothing waits, so no card");
const overview = renderToStaticMarkup(createElement(OverviewSection, { data, houseBrief: "TEST HOUSE BRIEF" }));
assert.ok(overview.includes("TEST HOUSE BRIEF") && !overview.includes('id="design-fees"'), "Overview retains house information, not the full billing panel");
assert.doesNotMatch(overview, /วันโอนกรรมสิทธิ์|ไม่มีสิทธิ์ดูเอกสาร/);
const withoutFinance = renderToStaticMarkup(createElement(OverviewSection, { data: { ...data, finance: null, agreement: null, sale: { ...sale, brand: "TARAVILLE" as const, can_finance: false } }, houseBrief: null }));
assert.match(withoutFinance, /วันโอนกรรมสิทธิ์.*วันส่งมอบบ้าน.*ไม่มีสิทธิ์ดูเอกสารและข้อมูลการเงิน/, "A reader without finance keeps the handover days and learns why the rest is missing");
assert.doesNotMatch(withoutFinance, /ราคาสุทธิ|โทรศัพท์ลูกค้า/);
// ADR 0097: the last BKP stage says what is still missing before the house is handed over and the project closed.
const stageRow = (accepted: boolean) => ({ id: id(9), is_active: true, needs_acceptance: true, accepted_at: accepted ? "2026-12-01T00:00:00Z" : null, net_cents: "100000", balance: { is_active: true, outstanding_cents: accepted ? "0" : "100000" } }) as unknown as import("./agreement-models").AgreementDetail["instalments"][number];
const handover = (patch: Partial<import("./models").SalesCase>, accepted: boolean) => renderToStaticMarkup(createElement(BkpHandoverSection, { data: { ...data, sale: { ...sale, status: "contracted", ...patch }, agreement: { is_settled: accepted, documents: [], instalments: [stageRow(accepted)] } } }));
assert.match(handover({}, false), /ตรวจรับงานให้ครบทุกงวดก่อน.*0\/1 งวด.*1,000/);
assert.match(handover({}, true), /บันทึกวันส่งมอบได้เมื่อ.*1\/1 งวด/);
assert.match(handover({ handover_date: "2026-12-20" }, true), /รอผู้บริหารปิดโครงการ/);
assert.doesNotMatch(handover({}, true), /ค่าออกแบบค้าง/);
assert.match(handover({ handover_date: "2026-12-20", can_complete: true }, true), /ปิดโครงการได้/);
assert.match(handover({ status: "completed", handover_date: "2026-12-20" }, true), /ปิดโครงการแล้ว/);
assert.match(handover({ status: "draft" }, false), /เริ่มหลังเซ็นสัญญา/);
assert.match(handover({ status: "cancelled" }, false), /ยกเลิกแล้ว/);
// Every Taraville stage draws its own card, also before anything was made there.
const stage = (tab: import("./case-progress").CaseTab) => renderToStaticMarkup(createElement(TaravilleStage, { tab, data: { ...data, sale: { ...sale, brand: "TARAVILLE" as const }, finance: { ...data.finance, pending: [], documents: [] } } }));
for (const [tab, title] of [["summary", "สรุปการจอง"], ["booking", "สัญญาจอง"], ["sale-contract", "สัญญาจะซื้อจะขาย"], ["down", "งวดดาวน์"], ["transfer", "วันโอน"]] as const) assert.ok(stage(tab).includes(title), `${tab} names its paper`);
console.log("PASS: tabs precede workflow, focused header, pending-first money, collapsed history and overview isolation");

type AgreementDocument = import("./agreement-models").AgreementDetail["documents"][number];
const quote = (revision: number, state = "offered", priced = true): AgreementDocument => ({
  id: id(100 + revision), kind: "quotation", revision, state, version: 1, number: `TEST-Q${revision}`, evidence_path: null,
  payload: { total_cents: priced ? "120000000" : "0", price_set: priced },
});
const quotationPage = (documents: AgreementDocument[], actions: import("./tasks").Task[] = []) =>
  renderToStaticMarkup(createElement(QuotationSection, { data: { ...data,
    agreement: { is_settled: false, documents, instalments: [] }, tasks: actions } }));
const issueQuote: import("./tasks").Task = { name: "issue-quotation", label: "ออกใบเสนอราคา", group: "main" };
const acceptOld: import("./tasks").Task = { name: "accept-quotation", label: "บันทึกลูกค้ายอมรับใบเสนอราคา", row: id(102), group: "main" };
const revisions = [quote(1, "accepted"), quote(3, "offered", false), quote(2), quote(4, "cancelled")];
const quoteHtml = quotationPage(revisions, [issueQuote, acceptOld]);
assert.ok(quoteHtml.indexOf("TEST-Q3") < quoteHtml.indexOf("TEST-Q1"), "Highest active revision is featured even with an accepted older revision");
assert.ok(quoteHtml.indexOf("TEST-Q1") < quoteHtml.indexOf("<details"), "Accepted older revision stays visible outside history");
assert.ok(quoteHtml.indexOf("<details") >= 0 && quoteHtml.indexOf("TEST-Q4") > quoteHtml.indexOf("<details"), "Cancelled (superseded) revisions appear only inside the collapsed history (ADR 0075)");
assert.ok(quoteHtml.includes("ยกเลิกแล้ว"), "A cancelled revision shows its cancelled status");
assert.match(quoteHtml, /<details[^>]*><summary>ประวัติฉบับก่อน · 2 ฉบับ · บันทึกลูกค้ายอมรับได้ 1 ฉบับ/);
assert.ok(quoteHtml.includes("บันทึกลูกค้ายอมรับฉบับที่ 2"), "Old eligible revision retains its acceptance action (now a drawer trigger)");
assert.match(quotationPage([quote(3, "offered", false)], [issueQuote]), /ต้องจัดทำฉบับใหม่พร้อมราคา/);
const oldEligible = quotationPage([quote(3, "offered", false), quote(2)], [acceptOld]);
assert.match(oldEligible, /เลือกฉบับก่อนที่มีราคาในประวัติ/);
assert.doesNotMatch(oldEligible, /ไม่มีงานแก้ไขหรือยอมรับที่ทำได้/);
assert.match(quotationPage([quote(1, "offered", false)]), /ไม่มีงานแก้ไขหรือยอมรับที่ทำได้/);
assert.doesNotMatch(quotationPage([quote(1)]), /task=issue-quotation|task=accept-quotation|บันทึกลูกค้ายอมรับฉบับที่/);
assert.match(quotationPage([]), /ยังไม่มีใบเสนอราคา/);
assert.equal(revisions[0].revision, 1, "Rendering does not mutate source ordering");
console.log("PASS: latest quotation, visible accepted revision, collapsed actionable history and permission-safe links");

function uploadStatus(path: string, pending: boolean, grouped = false) {
  const state: unknown[] = [{ name: "test.pdf" }, path, "", pending];
  const { EvidenceUpload } = load("../../app/(backoffice)/sales/evidence-upload.tsx", {
    react: { ...require("react"), useState: () => [state.shift(), () => {}] },
    "@supabase/ssr": { createBrowserClient: () => { throw new Error("No upload in render checks"); } },
    "@/lib/supabase/config": {}, ...components, ...fields,
  }) as typeof import("../../app/(backoffice)/sales/evidence-upload");
  return renderToStaticMarkup(createElement(EvidenceUpload, { caseId: sale.id, className: grouped ? "custom-evidence" : undefined }));
}
assert.match(uploadStatus("", false), /ยังไม่ได้อัปโหลด/);
assert.doesNotMatch(uploadStatus("", true), /ยังไม่ได้อัปโหลด|พร้อมบันทึกรายการ/);
assert.match(uploadStatus("", true), /กำลังอัปโหลด/);
assert.doesNotMatch(uploadStatus("saved-path", false), /ยังไม่ได้อัปโหลด|กำลังอัปโหลด/);
assert.match(uploadStatus("saved-path", false), /อัปโหลดสำเร็จ · พร้อมบันทึกรายการ/);
const selectedEvidence = uploadStatus("", false, true);
assert.match(selectedEvidence, /1\. เลือกไฟล์หลักฐาน/);
assert.match(selectedEvidence, /2\. อัปโหลดไฟล์ที่เลือก/);
assert.match(selectedEvidence, /เลือก test.pdf แล้ว · ยังไม่ได้อัปโหลด/);
assert.doesNotMatch(uploadStatus("", true, true), /ยังไม่ได้อัปโหลด<\/p>/);
const uploadedEvidence = uploadStatus("saved-path", false, true);
assert.match(uploadedEvidence, /name="proof_path" value="saved-path"/);
assert.equal((uploadedEvidence.match(/อัปโหลดสำเร็จ/g) ?? []).length, 1, "Grouped upload has one success status");
assert.doesNotMatch(uploadedEvidence, /<button/);
assert.match(uploadedEvidence, /test.pdf/);
console.log("PASS: selected, uploading and uploaded evidence statuses are distinct");

const signingEvidence = load("../../app/(backoffice)/sales/evidence-upload.tsx", {
  "@supabase/ssr": { createBrowserClient: () => { throw new Error("No upload in render checks"); } },
  "@/lib/supabase/config": {}, ...components, ...fields,
});
const { SignContractTask } = load("../../app/(backoffice)/sales/[id]/tasks/document-tasks.tsx", {
  "next/link": link, "@/lib/sales/money": money, "@/lib/sales/design-fees": load("./design-fees.ts"), "@/lib/sales/contract-paper": {},
  "@/app/(backoffice)/walkin/action-form": { ActionForm: ({ children, label }: { children: unknown; label: string }) => createElement("form", null, children as string, createElement("button", { type: "submit" }, label)) },
  "@/lib/sales/queries": {}, "../../agreement-actions": { signContract: () => {} }, "../../adjustment-actions": {}, "../../money-actions": {},
  "../../evidence-upload": signingEvidence, "./contract-addendum-form": {}, "./quotation-editor": {}, "./contract-wizard": {}, "./paper-panels": {}, "./requote-form": {}, "@/lib/sales/contract-draft": {}, "@/lib/sales/tasks": tasks,
  "../../documents/[id]/agreement-content": {}, "./task-data": { idOf: () => ({}) }, "./design-packages": {}, "./payment-method-fields": {},
  ...components, ...fields, "../contract-lock-view": {},
  "./quotation-acceptance-styles": load("../../app/(backoffice)/sales/[id]/tasks/quotation-acceptance-styles.ts"),
}) as typeof import("../../app/(backoffice)/sales/[id]/tasks/document-tasks");
const signingDocument: AgreementDocument = { ...quote(3), id: id(303), kind: "contract", state: "awaiting_signature", number: "TEST-C3",
  payload: { total_cents: "123456789", customer: { full_name: "Contract snapshot signer", phone: "0000000000", site_address: "Test site" },
    schedule_input: [{ label: "Deposit", basis_points: 1000, progress_percent: null, work_description: "" },
      { label: "Work", basis_points: 9000, progress_percent: 100, work_description: "Test work" }] } };
const signingData = { sale, agreement: { is_settled: false, documents: [signingDocument], instalments: [] },
  finance: null, refunds: [], owners: [], reservation: null, staffId: id(3), row: signingDocument.id };
const signingHtml = renderToStaticMarkup(createElement(SignContractTask, signingData));
assert.match(signingHtml, /TEST-C3 · ฉบับที่ 3/);
assert.match(signingHtml, /Contract snapshot signer/);
assert.match(signingHtml, /1,234,567.89 บาท.*2 งวด/);
assert.match(signingHtml, /สัญญาและตารางงวดที่ลงนามแล้ว/);
assert.match(signingHtml, /1\. เลือกไฟล์หลักฐาน/);
assert.match(signingHtml, /2\. อัปโหลดไฟล์ที่เลือก/);
assert.match(signingHtml, /<input(?=[^>]*type="checkbox")(?=[^>]*name="confirmed")(?=[^>]*required="")[^>]*>/);
assert.match(signingHtml, /name="proof_path" value=""/);
assert.match(signingHtml, /target="_blank"/);
assert.ok(signingHtml.includes(`/sales/documents/${signingDocument.id}`));
assert.equal(renderToStaticMarkup(createElement(SignContractTask, { ...signingData, row: "missing" })), "");
assert.equal(renderToStaticMarkup(createElement(SignContractTask, { ...signingData,
  agreement: { ...signingData.agreement, documents: [{ ...signingDocument, state: "signed" }] } })), "");
console.log("PASS: signing form exact document context, grouped explicit upload, confirmation and stale-row safety");
