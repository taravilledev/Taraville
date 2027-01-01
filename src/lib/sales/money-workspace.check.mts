import assert from "node:assert/strict";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { loadWith } from "../load-for-check.mjs";
import type { SummaryData } from "../../app/(backoffice)/sales/[id]/task-link";

// Drawer shells are stubbed to name + trigger: the forms inside have their own checks.
const taskStubs = new Proxy({}, { get: () => () => null });
const load = loadWith({ "@/components/drawer": { Drawer: ({ name, trigger }: { name: string; trigger: ReactNode }) => createElement("span", { "data-drawer": name }, trigger) },
  "./tasks/money-tasks": taskStubs, "./tasks/confirm-payment-task": taskStubs, "./tasks/exception-tasks": taskStubs, "./tasks/document-tasks": taskStubs });
const models = load("lib/sales/models.ts") as typeof import("./models");
const financial = load("lib/sales/financial-models.ts") as typeof import("./financial-models");
const { buttonVariants } = load("components/ui/button.tsx") as typeof import("../../components/ui/button");
const { BkpMoneySection } = load("app/(backoffice)/sales/[id]/bkp-money-section.tsx") as typeof import("../../app/(backoffice)/sales/[id]/bkp-money-section");
const { PendingPayments } = load("app/(backoffice)/sales/[id]/pending-payments.tsx") as typeof import("../../app/(backoffice)/sales/[id]/pending-payments");
const { TaravilleMoney } = load("app/(backoffice)/sales/[id]/taraville-money.tsx") as typeof import("../../app/(backoffice)/sales/[id]/taraville-money");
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
const render = (next: SummaryData = data) => renderToStaticMarkup(createElement(BkpMoneySection, { data: next, staffId: "staff", isExecutive: false }));
const noRights = render();
assert.match(noRights, /ยังไม่มีแพ็กเกจค่าออกแบบ/);
assert.doesNotMatch(noRights, /\?task=/, "No write action without registry authorization");
assert.match(noRights, /รอตรวจรับงาน/);
assert.match(render({ ...data, agreement: { is_settled: false, documents: [], instalments: [] } }), /tab=contract/);
assert.ok(noRights.indexOf('id="pending"') < noRights.indexOf('id="schedule"'), "Pending comes before the schedule");
assert.doesNotMatch(noRights, /id="prepare"/, "No card for money this reader cannot record");
const acceptance = render({ ...data, tasks: [{ name: "acceptance", label: "Acceptance", row: row.id, group: "main" }] });
// Class names as they appear in rendered markup (React escapes & and \').
const defaultButton = renderToStaticMarkup(createElement("a", { className: buttonVariants({ size: "auto" }) })).match(/class="([^"]*)"/)![1];
assert.equal(acceptance.split(`class="${defaultButton}"`).length - 1, 0, "The next-step box holds the primary action, so a row's button is quiet");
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
assert.match(render(receiptData), /id="receipts".*ประวัติใบเสร็จรับเงิน \(1\).*TEST-R1.*100\.00/);
assert.match(render(receiptData), /task=fix-receipt/);
const refundData: SummaryData = { ...data, refunds: [{ id: id(11), root_payment_id: id(12), amount_cents: "10000", reason: "Synthetic refund", state: "approved", requested_by: id(3),
  requested_by_name: "Synthetic", requested_at: "2026-11-14", decided_by: id(3), decision_note: null, document_id: null }],
  tasks: [{ name: "pay-refund", label: "Refund", row: id(11), group: "exception" }] };
assert.match(render(refundData), /id="refunds".*คืนเงินจริง \(1\)/);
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
assert.match(signedHtml, /ค่าออกแบบ<\/h2>.*?<p[^>]*>รวมในราคาสัญญาแล้ว/);
assert.doesNotMatch(signedHtml, /คงเหลือ 12,000|task=issue-design-invoice/);
assert.match(signedHtml, /รอออกบิล <span>0<\/span>/);
assert.match(signedHtml, /ยอดตามแพ็กเกจ/);
assert.match(closedHtml, /ยอดปิดงานปัจจุบัน.*ยังต้องรับ<\/dt><dd[^>]*>0\.00<.*ค่าออกแบบ \(อ้างอิง\)/, "What is still owed comes from the closeout, above the old rows");
assert.doesNotMatch(closedHtml, /12,000\.00|คงเหลือ/);
assert.match(closedHtml, /ยอดเดิมก่อนปิดงาน/);
assert.match(render({ ...closedData, closeout: null }), /ยังไม่มีสรุปปิดงาน/);
assert.match(render({ ...closedData, finance: { ...closedData.finance!, pending: [payment] }, tasks: paymentData.tasks }), /data-drawer="confirm-payment-/,
  "Closing context does not suppress authorized pending confirmations");
const legacy = renderToStaticMarkup(createElement(PendingPayments, { data: { ...paymentData, sale: { ...sale, brand: "TARAVILLE" } }, payments: [payment] }));
assert.match(legacy, /^<section id="pending"/);
assert.match(legacy, /Synthetic payer/);
const legacyMoney = renderToStaticMarkup(createElement(TaravilleMoney, { data: { ...paymentData, sale: { ...sale, brand: "TARAVILLE" } } }));
assert.match(legacyMoney, /^<section id="pending"/);
assert.match(legacyMoney, /id="other-rows"/, "A row that belongs to no collection point keeps its own line");
const pointMoney = renderToStaticMarkup(createElement(TaravilleMoney, { data: { ...paymentData, sale: { ...sale, brand: "TARAVILLE" },
  agreement: { ...data.agreement!, instalments: [{ ...invoicedRow, label: "วันทำสัญญา" }] }, tasks: [{ name: "prepare-instalment", label: "Collect", row: row.id, group: "main" }] } }));
assert.ok(pointMoney.indexOf('id="waiting"') > 0 && pointMoney.indexOf('id="waiting"') < pointMoney.indexOf('id="schedule"'), "An open invoice waits above the collection points");
assert.equal(pointMoney.match(/>รับเงิน</g)?.length, 2, "Receive sits on the waiting invoice and on its point");
assert.doesNotMatch(pointMoney, /id="other-rows"/);
assert.match(legacyMoney, /id="receipts"/);
assert.doesNotMatch(legacyMoney, /ประวัติใบแจ้งชำระ/, "No invoice, no empty list");
const paidId = id(20);
const paidInvoice = renderToStaticMarkup(createElement(TaravilleMoney, { data: { ...paymentData, sale: { ...sale, brand: "TARAVILLE" },
  finance: { ...paymentData.finance!, documents: [{ id: paidId, number: "TEST-I1", kind: "invoice", state: "issued", document_date: "2026-11-14", amount_cents: null }] },
  agreement: { ...data.agreement!, instalments: [{ ...invoicedRow, label: "วันทำสัญญา", invoice_document_id: paidId, balance: { ...invoicedRow.balance!, outstanding_cents: "0" } }] } } }));
assert.doesNotMatch(paidInvoice, /id="waiting"/, "A paid invoice waits for nothing");
assert.match(paidInvoice, new RegExp(`ประวัติใบแจ้งชำระ \\(1\\).*href="/sales/documents/${paidId}".*ใบแจ้งชำระ วันทำสัญญา`), "A paid invoice can still be opened");
for (const box of ['id="design-fees"', 'id="billing-notes"', 'aria-label="กรองสถานะรายการชำระ"']) {
  assert.ok(render().includes(box), `${box} marks the BKP money page; when it changes there, change it here`);
  assert.ok(!legacyMoney.includes(box), `Taraville does not use the BKP money workspace: ${box}`);
}
console.log("PASS: unified finance composition, pending-first, action/status/date hierarchy, permissions, actionable history and Taraville preservation");
