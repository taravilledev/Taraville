import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const require = createRequire(import.meta.url);
function load(path: string, imports: Record<string, unknown> = {}) {
  const exports: Record<string, unknown> = {};
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText,
    { exports, require: (name: string) => imports[name] ?? require(name) });
  return exports;
}
const money = load("./money.ts");
const fees = load("./design-fees.ts");
const dates = load("./date.ts");
const tasks = load("./tasks.ts") as typeof import("./tasks");
const css = { default: {} };
const utils = load("../utils.ts");
const ui = (file: string, imports: Record<string, unknown> = {}) => load(`../../components/${file}`, { "@/lib/utils": utils, ...imports });
const app = (file: string, imports: Record<string, unknown> = {}) => load(`../../app/(backoffice)/sales/[id]/${file}`, imports);
const link = { default: ({ children, prefetch: _prefetch, ...props }: Record<string, unknown>) => { void _prefetch; return createElement("a", props, children as string); } };
const workspaceStyles = app("workspace-styles.ts");
const components = { "@/components/status": ui("status.tsx"), "@/components/ui/button": ui("ui/button.tsx"), "@/components/check-row": ui("check-row.tsx"),
  "@/components/ui/field": ui("ui/field.tsx", { "@/components/ui/label": ui("ui/label.tsx"), "@/components/ui/separator": ui("ui/separator.tsx") }),
  "@/components/ui/textarea": ui("ui/textarea.tsx"), "@/components/ui/input": ui("ui/input.tsx"), "@/components/ui/native-select": ui("ui/native-select.tsx") };
const workspaceHeading = app("workspace-heading.tsx", { "next/link": link, "./workspace-styles": workspaceStyles });
const instalmentCards = app("design-instalment-cards.tsx", { "next/link": link, "@/lib/sales/finance-collection": load("./finance-collection.ts", { "./tasks": tasks, "./money": money, "./date": dates }),
  "@/lib/sales/date": dates, "@/lib/sales/money": money, "@/lib/sales/tasks": tasks, "./workspace-styles": workspaceStyles, ...components });
// Drawer shells are stubbed to name + trigger: the package form inside has its own checks.
const imports = { "next/link": link, "@/lib/sales/money": money, "@/lib/sales/design-fees": fees, "@/lib/sales/tasks": tasks,
  "./workspace-heading": workspaceHeading, "./design-instalment-cards": instalmentCards, "./workspace-styles": workspaceStyles, ...components,
  "./tasks/document-tasks": new Proxy({}, { get: () => () => null }),
  "@/components/drawer": { Drawer: ({ name, trigger }: { name: string; trigger: unknown }) => createElement("span", { "data-drawer": name }, trigger as string) } };
const { DesignBillingPanel } = load("../../app/(backoffice)/sales/[id]/design-billing-panel.tsx", imports) as typeof import("../../app/(backoffice)/sales/[id]/design-billing-panel");
const financial = load("./financial-models.ts", { "./models": load("./models.ts") }) as typeof import("./financial-models");
const { financialSchema } = financial;
const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const sale = { id: id(1), code: "BKP-TEST", brand: "BAAN_KUNAPAP" as const, lead_id: id(2), responsible_id: id(3), status: "draft" as const,
  version: 1, customer_name: "Synthetic customer", can_finance: true, project_id: null, unit_id: null, customer_id: id(4),
  responsible_name: "Synthetic owner", lead_owner_name: "Synthetic owner", can_edit: true, can_assign: false, transfer_date: null, handover_date: null, can_complete: false, permissions: {} };
const finance = financialSchema.parse({ case_id: sale.id, version: 1, issuer_ready: true, can_change_design: true,
  design_plan: { tier: "under150", usable_area: "53", total_cents: "1200000", instalments: ["350000", "350000", "500000"], note: "" },
  pending: [], payments: [], documents: [] });
const base = { brand: sale.brand, status: sale.status, can: { "billing.issue": true, "financial.prepare": true }, canAssign: false, hasNetPrice: false, isSettled: false, hasHandover: false, canComplete: false,
  design: { canChange: true, amounts: finance.design_plan!.instalments }, isBalanceOpen: false, hasUnpaidDown: false, isDownPlanClosed: false, hasSettlement: false, hasTransferDate: false, canReserve: false, hasBookingContract: false, isBookingPaid: false, hasPayments: false, plotHeld: false, unitOptions: 0,
  pendingPaymentIds: [], receipts: [], quotations: [], contracts: [], instalments: [], workAcceptance: [], refunds: [] };
const render = (patch: Partial<typeof finance> = {}, actionList = tasks.availableTasks(base)) => renderToStaticMarkup(createElement(DesignBillingPanel, { sale, finance: { ...finance, ...patch }, agreement: { documents: [], instalments: [], is_settled: false }, tasks: actionList }));
const initial = render();
for (const text of ["ออกแบบ", "พื้นที่ใช้สอยจริง", "53 ตร.ม.", "12,000.00 บาท", "3 งวด", "tab=money#design-fees"]) assert.ok(initial.includes(text), text);
assert.match(initial, /task=issue-design-invoice&amp;row=1/, "ADR 0058: design-fee billing lives on the ออกแบบ stage");
assert.match(initial, /data-drawer="design"/, "Package form opens as a drawer");
const bill = { id: id(5), position: 1, label: "ส่งมอบแบบแปลน", amount_cents: "350000", due_date: "2026-11-30", document_id: id(6), state: "issued" as const,
  pending_id: id(7), receipt_document_id: null, received_cents: "0", pending_cents: "350000", has_confirmed_payment: false };
const pending = render({ design_bills: [bill], pending: [{ id: id(7), kind: "design_fee", amount_cents: "350000", method: "cash", paid_date: "2026-11-09", payer_name: "Synthetic payer", description: "Design", proof_path: null }] }, []);
assert.match(pending, /tab=money#pending/);
assert.match(pending, /มีเงินค่าแบบรอยืนยัน 1 รายการ/);
assert.doesNotMatch(pending, /Synthetic payer|task=confirm-payment|task=prepare-design-payment/);
const readonly = render({ can_change_design: false }, []);
assert.doesNotMatch(readonly, /data-drawer="design"/);
assert.match(readonly, /ตรวจบิลและประวัติเงินที่หน้าการเงิน/);
const noPlan = render({ design_plan: null });
assert.match(noPlan, /ยังไม่ได้เลือกแพ็กเกจ/);
assert.match(noPlan, /เลือกแพ็กเกจและกรอกพื้นที่ใช้สอยจริง/);
assert.match(initial, /tab=documents/);
const freePlan = { tier: "under150", usable_area: "60.000", total_cents: "0", instalments: ["0", "0", "0"], note: "" };
const free = render({ design_plan: freePlan });
assert.match(free, /ออกแบบฟรี · ต่ำกว่า 150 ตร\.ม\./);
assert.match(free, /ราคาปกติ <s>12,000\.00 บาท<\/s>/);
assert.match(free, /ไม่มีงวดเรียกเก็บ/);
assert.doesNotMatch(free, /งวด 1\/3|ออกใบแจ้งชำระ<\/a>/, "A free design offers no instalment to bill");
const { DesignPackages } = app("tasks/design-packages.tsx", { "@/lib/sales/design-fees": fees, "@/lib/sales/money": money, "@/lib/utils": utils, ...components }) as typeof import("../../app/(backoffice)/sales/[id]/tasks/design-packages");
const packageForm = (plan: Parameters<typeof DesignPackages>[0]["plan"], area = "60.000") => renderToStaticMarkup(createElement(DesignPackages, { initialArea: area, plan }));
const freeForm = packageForm(freePlan);
assert.match(freeForm, /<input(?=[^>]*value="free")(?=[^>]*checked="")[^>]*>/);
assert.match(freeForm, /type="hidden" name="free" value="on"/);
assert.doesNotMatch(freeForm, /name="custom"|name="instalment_1"|ปรับยอดงวด/);
assert.doesNotMatch(freeForm, /<input(?=[^>]*value="under150")(?=[^>]*(?:disabled|checked)="")[^>]*>/, "The package of the area stays selectable to undo free");
assert.match(freeForm, /<input(?=[^>]*value="under200")(?=[^>]*disabled="")[^>]*>/);
assert.doesNotMatch(packageForm({ ...freePlan, total_cents: "1200000", instalments: ["350000", "350000", "500000"] } as typeof freePlan), /name="free"/);
assert.match(packageForm({ ...freePlan, tier: "custom" }, "350"), /value="custom"/, "Free over 300 sq m can go back to a custom fee");
const actionForm = { ActionForm: ({ children, label }: { children: unknown; label: string }) => createElement("form", null, children as string, createElement("button", { type: "submit" }, label)) };
const paymentPaper = load("../../app/(backoffice)/sales/[id]/tasks/payment-paper.tsx", {
  "next/image": { default: (props: Record<string, unknown>) => createElement("img", props) },
  "@/app/(backoffice)/walkin/action-form": actionForm,
  "@/lib/sales/money": money, "@/lib/sales/financial-models": financial,
  "@/lib/sales/date": dates,
  "../../evidence-upload": { EvidenceUpload: () => createElement("input", { type: "hidden", name: "proof_path", value: "" }) },
  "../../documents/[id]/receipt-paper": { ReceiptPaper: () => null }, "@/lib/sales/down-plan": load("./down-plan.ts"), "@/lib/sales/transfer-day": load("./transfer-day.ts"),
  "../../documents/[id]/taraville-receipt-paper": { TaravilleReceiptPaper: () => null },
  "./payment-paper.module.css": css, ...components,
});
const taskViews = load("../../app/(backoffice)/sales/[id]/tasks/design-billing-tasks.tsx", {
  "@/app/(backoffice)/walkin/action-form": actionForm, "./payment-paper": paymentPaper,
  "../../design-billing-actions": { issueDesignInvoice: () => {}, prepareDesignPayment: () => {}, cancelDesignInvoice: () => {} },
  "../../evidence-upload": { EvidenceUpload: () => null }, ...components,
  "./task-data": { idOf: () => ({}) }, "@/lib/sales/money": money, "@/lib/sales/date": dates,
}) as typeof import("../../app/(backoffice)/sales/[id]/tasks/design-billing-tasks");
const data = { sale, finance: { ...finance, design_bills: [{ ...bill, pending_id: null }] }, agreement: null, staffId: id(3), reservation: null, refunds: [], owners: [] };
const issue = renderToStaticMarkup(createElement(taskViews.IssueDesignInvoiceTask, { ...data, row: "1" }));
assert.match(issue, /<input(?=[^>]*type="date")(?=[^>]*name="due_date")(?=[^>]*required="")[^>]*>/);
assert.match(issue, /<input(?=[^>]*name="due_date")(?=[^>]*value="")[^>]*>/, "Due date starts explicitly blank");
assert.ok(issue.includes("แก้ไขใบแจ้งชำระบนเอกสาร") && issue.includes("ดูตัวอย่างเอกสาร"));
const prep = renderToStaticMarkup(createElement(taskViews.PrepareDesignPaymentTask, { ...data, row: bill.id }));
assert.ok(prep.includes("3,500.00") && prep.includes("แก้ยอดไม่ได้"));
assert.ok(prep.includes("เตรียมใบเสร็จบนเอกสาร") && prep.includes("ดูตัวอย่างเอกสาร"));
assert.match(prep, /<textarea(?=[^>]*name="description")[^>]*>/);
assert.equal((prep.match(/<form/g) ?? []).length, 1, "Payment paper does not nest forms");
assert.doesNotMatch(prep, /name="(?:amount|amount_cents)"/, "Amount cannot be edited or sent by the payment form");
assert.equal(renderToStaticMarkup(createElement(taskViews.PrepareDesignPaymentTask, { ...data, finance: { ...data.finance, design_bills: [bill] }, row: bill.id })), "");
console.log("PASS: design package-only summary, finance bridge, permissions, explicit due date and immutable full-bill payment");
