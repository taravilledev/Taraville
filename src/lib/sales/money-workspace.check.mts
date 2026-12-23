import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import type { SummaryData } from "../../app/(backoffice)/sales/[id]/summary-sections";

const require = createRequire(import.meta.url);
function load(path: string, imports: Record<string, unknown> = {}) {
  const exports: Record<string, unknown> = {};
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText,
    { exports, require: (name: string) => imports[name] ?? require(name) });
  return exports;
}
const models = load("./models.ts") as typeof import("./models");
const financial = load("./financial-models.ts", { "./models": models }) as typeof import("./financial-models");
const utils = load("../utils.ts");
const ui = (file: string) => load(`../../components/${file}`, { "@/lib/utils": utils });
const app = (file: string) => load(`../../app/(backoffice)/sales/[id]/${file}`);
const tasks = load("./tasks.ts");
const taskStubs = new Proxy({}, { get: () => () => null });
const button = ui("ui/button.tsx");
// Drawer shells are stubbed to name + trigger: the money forms inside have their own checks.
const drawerStubs = { "@/components/drawer": { Drawer: ({ name, trigger }: { name: string; trigger: unknown }) => createElement("span", { "data-drawer": name }, trigger as string) }, "@/components/ui/button": button };
const common = {
  "@/lib/utils": utils, "@/lib/sales/models": models, "./workspace-styles": app("workspace-styles.ts"), "./finance-collection-styles": app("finance-collection-styles.ts"),
  "@/components/notice": ui("notice.tsx"), "@/components/status": ui("status.tsx"), "@/components/panel": ui("panel.tsx"), "@/components/facts": ui("facts.tsx"), "@/components/ui/button": button,
  "./money-drawers": load("../../app/(backoffice)/sales/[id]/money-drawers.tsx", { ...drawerStubs, "@/lib/sales/tasks": tasks, "./tasks/money-tasks": taskStubs, "./tasks/confirm-payment-task": taskStubs, "./tasks/exception-tasks": taskStubs }),
  "next/link": { default: ({ children, prefetch: _prefetch, ...props }: Record<string, unknown>) => { void _prefetch; return createElement("a", props, children as string); } },
  "@/lib/sales/reservation-models": load("./reservation-models.ts"), "@/lib/sales/money": load("./money.ts"), "@/lib/sales/date": load("./date.ts"), "@/lib/sales/tasks": load("./tasks.ts"),
  "@/lib/sales/financial-models": financial,
};
const heading = load("../../app/(backoffice)/sales/[id]/workspace-heading.tsx", common);
const pending = load("../../app/(backoffice)/sales/[id]/pending-payments.tsx", common) as typeof import("../../app/(backoffice)/sales/[id]/pending-payments");
const transferDayModel = load("./transfer-day.ts");
const collectionPointsModel = load("./collection-points.ts", { "./tasks": common["@/lib/sales/tasks"], "./transfer-day": transferDayModel });
const openLink = load("../../components/open-link.tsx", { "next/link": common["next/link"], "lucide-react": new Proxy({}, { get: () => () => null }), "@/lib/utils": utils });
const collectBox = load("../../app/(backoffice)/sales/[id]/collect-box.tsx", { "next/link": common["next/link"], "@/lib/sales/tasks": common["@/lib/sales/tasks"], "@/lib/sales/money": common["@/lib/sales/money"], "@/lib/sales/date": common["@/lib/sales/date"],
  "@/components/ui/button": ui("ui/button.tsx"), "@/components/status": ui("status.tsx"), "@/components/open-link": openLink });
const collectionModel = load("./finance-collection.ts", { "./tasks": common["@/lib/sales/tasks"], "./money": common["@/lib/sales/money"], "./date": common["@/lib/sales/date"] });
const collectionView = load("../../app/(backoffice)/sales/[id]/finance-collection.tsx", common);
const { BkpMoneySection } = load("../../app/(backoffice)/sales/[id]/bkp-money-section.tsx", { ...common,
  "./workspace-heading": heading, "./pending-payments": pending, "./finance-collection": collectionView, "@/lib/sales/finance-collection": collectionModel,
}) as typeof import("../../app/(backoffice)/sales/[id]/bkp-money-section");
const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const sale = models.caseDetailSchema.parse({ id: id(1), code: "BKP-TEST", brand: "BAAN_KUNAPAP", lead_id: id(2), responsible_id: id(3), status: "contracted",
  version: 1, customer_name: "Synthetic", can_finance: true, project_id: null, unit_id: null, customer_id: id(4), responsible_name: "Synthetic", lead_owner_name: "Synthetic",
  can_edit: false, can_assign: false, permissions: { "financial.confirm": true, "receipt.issue": true } });
const row = { id: id(5), contract_id: id(6), charge_kind: "house" as const, is_active: true, position: 1, label: "งานโครงสร้าง", gross_cents: "50000", credit_cents: "10000", net_cents: "40000",
  progress_percent: 20, needs_acceptance: true, accepted_at: null, acceptance_path: null, acceptance_date: null, due_date: null, invoice_id: null,
  invoice_document_id: null, balance: null };
const data: SummaryData = { sale, finance: financial.financialSchema.parse({ case_id: sale.id, version: 1, issuer_ready: true, can_change_design: false,
  design_plan: null, pending: [], payments: [], documents: [] }), agreement: { is_settled: false, documents: [], instalments: [row] }, refunds: [], closeout: null, tasks: [], work: [],
  summary: { net: null, received: "10000", outstanding: null } };
const render = (next: SummaryData = data) => renderToStaticMarkup(createElement(BkpMoneySection, { data: next, staffId: "staff" }));
const noRights = render();
assert.match(noRights, /ยังไม่กำหนดค่าออกแบบ/);
assert.doesNotMatch(noRights, /\?task=/, "No write action without registry authorization");
assert.match(noRights, /รอตรวจรับงาน/);
assert.match(render({ ...data, agreement: { is_settled: false, documents: [], instalments: [] } }), /tab=contract/);
assert.ok(noRights.indexOf('id="pending"') < noRights.indexOf('id="schedule"'), "Pending comes before the schedule");
assert.ok(noRights.includes('id="prepare"') && !noRights.includes("task=prepare-payment"), "Stable anchor without unauthorized action");
const acceptance = render({ ...data, tasks: [{ name: "acceptance", label: "Acceptance", row: row.id, group: "main" }] });
// Class names as they appear in rendered markup (React escapes & and \').
const defaultButton = renderToStaticMarkup(createElement("a", { className: (button as typeof import("../../components/ui/button")).buttonVariants({ size: "auto" }) })).match(/class="([^"]*)"/)![1];
assert.equal(acceptance.split(`class="${defaultButton}"`).length - 1, 1, "One primary action: the table is the only layout and the drawer is rendered once");
assert.equal(acceptance.split('data-drawer="acceptance-').length - 1, 1);
assert.ok(acceptance.includes(`data-drawer="acceptance-${row.id}"`), "Acceptance opens as a drawer for that row");
const acceptedRow = { ...row, accepted_at: "2026-11-11T00:00:00Z", acceptance_date: "2026-11-11", due_date: "2026-12-11" };
const acceptedData = { ...data, agreement: { ...data.agreement!, instalments: [acceptedRow] }, tasks: [{ name: "issue-invoice" as const, label: "Invoice", row: row.id, group: "main" as const }] };
assert.match(render(acceptedData), /task=issue-invoice/);
assert.match(render(acceptedData), /ตรวจรับ/);
assert.match(render(acceptedData), /ครบกำหนด/);
const invoicedRow = { ...acceptedRow, invoice_id: id(7), invoice_document_id: id(8), balance: { allocated_cents: "10000", outstanding_cents: "30000", net_cents: "40000", is_active: true } };
const invoiced = render({ ...data, agreement: { ...data.agreement!, instalments: [invoicedRow] }, tasks: [{ name: "prepare-instalment", label: "Collect", row: row.id, group: "main" }] });
assert.match(invoiced, /task=prepare-instalment/);
assert.match(invoiced, /รอรับชำระ/);
assert.match(invoiced, /300\.00 บาท/);
assert.match(invoiced, new RegExp(`/sales/documents/${id(8)}`));
const paid = render({ ...data, agreement: { is_settled: true, documents: [], instalments: [{ ...invoicedRow, balance: { ...invoicedRow.balance, outstanding_cents: "0" } }] } });
assert.match(paid, /ครบยอดแล้ว/);
assert.match(paid, /ชำระครบทุกงวดตามสัญญาแล้ว/);
const creditedRow = { ...acceptedRow, net_cents: "0", credit_cents: "50000",
  balance: { allocated_cents: "0", outstanding_cents: "0", net_cents: "0", is_active: true } };
const credited = render({ ...acceptedData, agreement: { is_settled: false, documents: [], instalments: [creditedRow] } });
assert.match(credited, /รอบันทึกสรุปเครดิต/);
assert.match(credited, /บันทึกสรุปเครดิตงวดนี้/);
assert.doesNotMatch(credited, /ครบยอดแล้ว|>ออกใบแจ้งชำระ<|data-done="true"/, "Unbilled credit-only rows are not complete");
const creditedComplete = render({ ...data, agreement: { is_settled: false, documents: [], instalments: [{ ...creditedRow, invoice_id: id(7), invoice_document_id: id(8) }] } });
assert.match(creditedComplete, /ครบยอดแล้ว/);
const inactiveBalance = render({ ...data, agreement: { is_settled: false, documents: [], instalments: [{ ...creditedRow, invoice_id: id(7),
  balance: { ...creditedRow.balance, is_active: false } }] } });
assert.doesNotMatch(inactiveBalance, /ครบยอดแล้ว|data-done="true"/, "Inactive invoice balances do not imply settlement");
const payment = { id: id(9), kind: "instalment" as const, amount_cents: "30000", method: "cash" as const, paid_date: "2026-11-14", payer_name: "Synthetic payer", description: "Synthetic pending", proof_path: null };
const paymentData: SummaryData = { ...data, finance: { ...data.finance!, pending: [payment] }, tasks: [{ name: "confirm-payment", label: "Confirm", row: payment.id, group: "main" }] };
const pendingHtml = render(paymentData);
assert.ok(pendingHtml.includes(`data-drawer="confirm-payment-${payment.id}"`), "Confirmation opens as a drawer for that payment");
assert.match(pendingHtml, /ยังไม่นับเป็นเงินรับจริงจนกว่าจะตรวจสอบและยืนยัน/);
assert.doesNotMatch(render({ ...paymentData, sale: { ...sale, permissions: {} } }), /data-drawer="confirm-payment-/);
const designOnly = render({ ...paymentData, finance: { ...data.finance!, pending: [{ ...payment, kind: "design_fee" }] } });
assert.match(designOnly, /Synthetic payer/);
assert.ok(designOnly.includes(`data-drawer="confirm-payment-${payment.id}"`), "Design and contract pending share the finance confirmation queue");
const receiptId = id(10);
const receiptData: SummaryData = { ...data, finance: { ...data.finance!, documents: [{ id: receiptId, number: "TEST-R1", kind: "receipt", state: "issued", document_date: "2026-11-14", amount_cents: "10000" }] },
  tasks: [{ name: "fix-receipt", label: "Correction", row: receiptId, group: "exception" }] };
assert.match(render(receiptData), /<details[^>]*open=""[^>]*><summary>ประวัติใบเสร็จรับเงิน/);
assert.match(render(receiptData), /แก้ไขเอกสารได้ 1 รายการ/);
assert.match(render(receiptData), /task=fix-receipt/);
const refundData: SummaryData = { ...data, refunds: [{ id: id(11), root_payment_id: id(12), amount_cents: "10000", reason: "Synthetic refund", state: "approved", requested_by: id(3),
  requested_by_name: "Synthetic", requested_at: "2026-11-14", decided_by: id(3), decision_note: null, document_id: null }],
  tasks: [{ name: "pay-refund", label: "Refund", row: id(11), group: "exception" }] };
assert.match(render(refundData), /id="refunds"[^>]*open=""/);
assert.match(render(refundData), /รอดำเนินการ 1 รายการ/);
assert.ok(render(refundData).includes(`data-drawer="pay-refund-${id(11)}"`), "Refund payment opens as a drawer for that refund");
const closedData: SummaryData = { ...data, sale: { ...sale, status: "cancelled" }, finance: { ...data.finance!,
  design_plan: { tier: "under150", usable_area: "53", total_cents: "1200000", instalments: ["350000", "350000", "500000"], note: "" } },
  summary: { net: null, received: "0", outstanding: "0" },
  closeout: { document_id: id(12), retained_cents: "0", received_cents: "0", remaining_cents: "0", refund_due_cents: "0" } };
const closedHtml = render(closedData);
const signedHtml = render({ ...closedData, sale, closeout: null, agreement: { ...data.agreement!, documents: [
  { id: row.contract_id, kind: "contract", state: "signed", number: "TEST-C1", revision: 1, version: 1, evidence_path: null, payload: {} },
] } });
assert.match(signedHtml, /ค่าออกแบบ<\/dt><dd>รวมในราคาสัญญาแล้ว/);
assert.doesNotMatch(signedHtml, /ค่าแบบคงเหลือ|task=issue-design-invoice/);
assert.match(signedHtml, /รอออกบิล <span>0<\/span>/);
assert.match(signedHtml, /ยอดตามแพ็กเกจ/);
assert.match(closedHtml, /ข้อมูลค่าแบบก่อนปิดงาน<\/dt><dd>ดูรายการอ้างอิงด้านล่าง/);
assert.match(closedHtml, /ยอดคงเหลือตามปิดงาน<\/dt><dd>0\.00 บาท/);
assert.doesNotMatch(closedHtml, /12,000\.00 บาท|ค่าแบบคงเหลือ/);
assert.match(closedHtml, /อ้างอิงก่อนปิดงาน/);
assert.match(render({ ...closedData, closeout: null }), /ยังไม่มีสรุปปิดงาน/);
assert.match(render({ ...closedData, finance: { ...closedData.finance!, pending: [payment] }, tasks: paymentData.tasks }), /data-drawer="confirm-payment-/,
  "Closing context does not suppress authorized pending confirmations");
const legacy = renderToStaticMarkup(createElement(pending.PendingPayments, { data: { ...paymentData, sale: { ...sale, brand: "TARAVILLE" } }, payments: [payment] }));
assert.match(legacy, /^<section class="[^"]*" id="pending">/);
assert.match(legacy, /Synthetic payer/);
const summarySections = load("../../app/(backoffice)/sales/[id]/summary-sections.tsx", { ...common,
  "./bkp-money-section": { BkpMoneySection }, "./pending-payments": pending, "./down-plan-panel": { DownPlanPanel: () => null }, "@/lib/sales/collection-points": collectionPointsModel, "@/lib/sales/transfer-day": transferDayModel, "./collect-box": collectBox, "@/components/open-link": openLink, "lucide-react": {}, "./bkp-documents": { BkpDocuments: () => null }, "./taraville-documents": { TaravilleDocuments: () => null },
}) as typeof import("../../app/(backoffice)/sales/[id]/summary-sections");
const legacyMoney = renderToStaticMarkup(createElement(summarySections.MoneySection, { data: { ...paymentData, sale: { ...sale, brand: "TARAVILLE" } } }));
assert.match(legacyMoney, /^<section class="[^"]*" id="pending">/);
assert.match(legacyMoney, /id="other-rows"/, "A row that belongs to no collection point keeps its own line");
const pointMoney = renderToStaticMarkup(createElement(summarySections.MoneySection, { data: { ...paymentData, sale: { ...sale, brand: "TARAVILLE" },
  agreement: { ...data.agreement!, instalments: [{ ...invoicedRow, label: "วันทำสัญญา" }] }, tasks: [{ name: "prepare-instalment", label: "Collect", row: row.id, group: "main" }] } }));
assert.ok(pointMoney.indexOf('id="waiting"') > 0 && pointMoney.indexOf('id="waiting"') < pointMoney.indexOf('id="schedule"'), "An open invoice waits above the collection points");
assert.equal(pointMoney.match(/>รับเงิน</g)?.length, 2, "Receive sits on the waiting invoice and on its point");
assert.doesNotMatch(pointMoney, /id="other-rows"/);
assert.match(legacyMoney, /<details[^>]*open=""[^>]*><summary>ประวัติใบเสร็จรับเงิน/);
assert.doesNotMatch(legacyMoney, /ประวัติใบแจ้งชำระ/, "No invoice, no empty list");
const paidId = id(20);
const paidInvoice = renderToStaticMarkup(createElement(summarySections.MoneySection, { data: { ...paymentData, sale: { ...sale, brand: "TARAVILLE" },
  finance: { ...paymentData.finance!, documents: [{ id: paidId, number: "TEST-I1", kind: "invoice", state: "issued", document_date: "2026-11-14", amount_cents: null }] },
  agreement: { ...data.agreement!, instalments: [{ ...invoicedRow, label: "วันทำสัญญา", invoice_document_id: paidId, balance: { ...invoicedRow.balance!, outstanding_cents: "0" } }] } } }));
assert.doesNotMatch(paidInvoice, /id="waiting"/, "A paid invoice waits for nothing");
assert.match(paidInvoice, new RegExp(`ประวัติใบแจ้งชำระ \\(1\\).*href="/sales/documents/${paidId}".*ใบแจ้งชำระ วันทำสัญญา`), "A paid invoice can still be opened");
assert.doesNotMatch(legacyMoney, /aria-label="งวดและรับเงิน"|สรุปยอดโครงการ/, "Taraville does not use the BKP money workspace");
console.log("PASS: unified finance composition, pending-first, action/status/date hierarchy, permissions, actionable history and Taraville preservation");
