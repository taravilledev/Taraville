import assert from "node:assert/strict";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { loadWith } from "../../../../../lib/load-for-check.mjs";

const load = loadWith({
  "../../slip-upload": { SlipUpload: ({ title }: { title: string }) => createElement("p", null, title) },
  "../agreement-actions": { recordAcceptance: () => {} }, "../evidence-upload": { EvidenceUpload: () => null },
});
const tasks = "app/(backoffice)/sales/[id]/tasks", papers = "app/(backoffice)/sales/documents/[id]";
const paper = load(`${tasks}/payment-paper.tsx`) as typeof import("./payment-paper");
const { InvoicePaper } = load(`${tasks}/invoice-paper.tsx`) as typeof import("./invoice-paper");
const { ReceivePaper } = load(`${tasks}/receive-paper.tsx`) as typeof import("./receive-paper");
const receiptPaper = load(`${papers}/receipt-paper.tsx`) as typeof import("../../documents/[id]/receipt-paper");
const taravilleReceipt = load(`${papers}/taraville-receipt-paper.tsx`) as typeof import("../../documents/[id]/taraville-receipt-paper");

// ---- Baan Kunapap invoices and receipts are typed on their own paper, with no preview screen (ADR 0096).
const shut = (why: string) => ({ title: "Synthetic", shut: { why } });
const bkp = { brand: "BAAN_KUNAPAP" as const, action: async () => ({ error: "" }), customer: { full_name: "Synthetic customer", address: "Synthetic address", salesperson: "Synthetic seller" },
  issuer: { legal_name: "Synthetic BKP Co.", address: "Synthetic office", contact: "000", tax_id: "0000000000000", payment_accounts: [], payment_contact: "" },
  panels: { customer: { title: "Customer", note: "", form: "customer form" }, company: shut("Executives only"), deal: shut("From the design fee"), paid: shut("From receipts") } };
const invoice = (props: Partial<ComponentProps<typeof InvoicePaper>> = {}) => renderToStaticMarkup(createElement(InvoicePaper, { ...bkp, label: "Design fee 1", amountCents: "350000", grossCents: "350000", ...props }));
const designInvoice = invoice({ hiddenFields: { position: "1" }, before: { label: "Plans delivered", note: "Synthetic note" } });
assert.equal((designInvoice.match(/<form/g) ?? []).length, 1);
assert.match(designInvoice, /aria-label="ใบแจ้งชำระที่กำลังกรอก"/);
assert.match(designInvoice, /<input(?=[^>]*type="date")(?=[^>]*name="due_date")(?=[^>]*value="")[^>]*>/, "The due date starts blank");
assert.match(designInvoice, /Synthetic BKP Co\..*3,500\.00/);
assert.ok(designInvoice.includes('name="position" value="1"'));
assert.doesNotMatch(designInvoice, /name="amount"|ดูตัวอย่าง|แปลงที่จอง/, "No amount to type, no preview step, no plot to go to");
assert.match(designInvoice, /aria-disabled="true"[^>]*>ยืนยันออกใบแจ้งชำระ/);
assert.match(invoice({ suggestedDueDate: "2099-12-01", before: { label: "Plans delivered", note: "" } }), /ติ๊กยืนยันว่าPlans deliveredก่อน/, "Billing waits for the delivery tick");
assert.match(invoice({ suggestedDueDate: "2099-12-01" }), /ติ๊กยืนยันก่อนออกใบแจ้งชำระ/);
assert.match(designInvoice, /data-go="customer\.full_name"[^>]*>Synthetic customer/);
assert.match(designInvoice, /data-go="deal\.amount"[^>]*>3,500\.00/);
const accepted = invoice({ suggestedDueDate: "2026-12-01", acceptanceDate: "2026-11-01" });
assert.match(accepted, /<input type="hidden" name="due_date" value="2026-12-01"/, "The contract sets this due date, so it is not typed");
assert.doesNotMatch(accepted, /type="date"/);
assert.match(accepted, /วันที่ตรวจรับจริง · ชำระภายใน 30 วัน/);
assert.match(accepted, /นับจากวันที่ตรวจรับจริง .* อีก 30 วันปฏิทินตามสัญญา/);
assert.match(invoice({ amountCents: "0", creditCents: "350000" }), /สรุปชำระด้วยเครดิตเดิม.*บันทึกงวดที่ชำระครบด้วยเครดิตเดิม/);

const receive = (props: Partial<ComponentProps<typeof ReceivePaper>> = {}) => renderToStaticMarkup(createElement(ReceivePaper, { ...bkp, caseId: "case", isReceiveNow: false, items: [{ kind: "instalment", description: "Instalment 1", owed: "350000" }], ...props }));
const instalment = receive({ hiddenFields: { invoice_id: "bill" } });
assert.match(instalment, /<input(?=[^>]*name="amount")(?=[^>]*value="3500.00")[^>]*>/, "The amount owed is suggested and can be changed");
assert.ok(instalment.includes('name="invoice_id" value="bill"') && instalment.includes('name="kind" value="instalment"'));
assert.ok(instalment.includes("ส่งรายการรับเงินเพื่อตรวจยืนยัน"));
assert.doesNotMatch(instalment, /name="funds_confirmed"|ดูตัวอย่าง/, "Preparing never confirms money");
const design = receive({ items: [{ kind: "design_fee", description: "Design fee 1", owed: "350000", isFixed: true }] });
assert.doesNotMatch(design, /name="amount"|ใส่ยอดค้าง/, "A design fee bill is paid whole");
assert.match(design, /data-go="deal\.amount"[^>]*>3,500\.00/);
assert.match(design, /<td>1\.00<\/td><td>งวด<\/td>/);
assert.match(receive({ items: [{ kind: "unallocated", description: "", owed: "0" }] }), /ใส่จำนวนเงินที่รับ/);

// ---- What the person who confirms the money sees, and the printed papers.
const receiptProps = { brand: "BAAN_KUNAPAP" as const, customerName: "Synthetic customer", customerAddress: "Synthetic address", label: "Design fee instalment", amountCents: "350000", issuer: bkp.issuer };
const preview = renderToStaticMarkup(createElement(paper.PaymentPaperPreview, { ...receiptProps, date: "2026-11-09", payerName: "<script>", method: "cash" }));
assert.match(preview, /Synthetic BKP Co\./, "The preview names the company the receipt will print");
assert.ok(preview.includes("&lt;script&gt;") && preview.includes("2569"));
assert.ok(!preview.includes("<input") && !preview.includes("<form"));
const taraville = { ...receiptProps, brand: "TARAVILLE" as const, plot: "D18(999/63)",
  issuer: { legal_name: "Synthetic Taraville Co.", address: "Synthetic office", contact: "000", tax_id: "0000000000000", payment_accounts: [], payment_contact: "" } };
const taravillePreview = renderToStaticMarkup(createElement(paper.PaymentPaperPreview, { ...taraville, date: "2026-12-22", payerName: "Other payer", method: "transfer" }));
assert.match(taravillePreview, /Synthetic Taraville Co\..*Synthetic office 000 เลขประจำตัวผู้เสียภาษีอากร 0000000000000/);
assert.match(taravillePreview, /แปลงที่<\/dt><dd><strong>D18\(999\/63\)/);
assert.match(taravillePreview, /ยังไม่ออกเลข.*✓<\/span>โอน.*ผู้ชำระ Other payer.*ยอดรับที่รอยืนยัน/);
assert.match(renderToStaticMarkup(createElement(paper.PaymentPaperPreview, { ...taraville, houseName: "บ้านเดี่ยว 2 ชั้น" })), /data-checked="true"[^>]*><span[^>]*>✓<\/span>บ้านเดี่ยว 2 ชั้น/, "The preview ticks the house type");
assert.match(renderToStaticMarkup(createElement(paper.PaymentPaperPreview, { ...taraville, issuer: null, plot: null })), /ธาราวิลล์.*แปลงที่<\/dt><dd><strong>—/, "Works before the migration");
assert.ok(!taravillePreview.includes("baan-kunapap-logo"), "Taraville never uses BKP logo");
const invoicePaper = (amountCents: string, invoice: { grossCents: string; creditCents: string; receivedCents?: string }) => renderToStaticMarkup(createElement(taravilleReceipt.TaravilleReceiptPaper, {
  isPreview: true, issuer: taraville.issuer, plot: taraville.plot, customer: { full_name: "Synthetic customer" }, label: taraville.label, amountCents, isInstalment: true, invoice: { dueDate: "2027-01-05", ...invoice } }));
const taravilleInvoice = invoicePaper("750000", { grossCents: "1000000", creditCents: "250000" });
// ADR 0091: an invoice issued after part of the money came in shows what it takes off.
const partPaid = invoicePaper("100000", { grossCents: "500000", creditCents: "0", receivedCents: "400000" });
assert.match(partPaid, /<td>2<\/td><td>หักเงินที่ชำระแล้ว<\/td>.*-4,000\.00/);
assert.doesNotMatch(taravilleInvoice, /หักเงินที่ชำระแล้ว/);
assert.match(taravilleInvoice, /ใบแจ้งชำระ<\/h3>.*Synthetic Taraville Co\..*D18\(999\/63\).*วันครบกำหนด<\/dt><dd><strong>5\/1\/2570/);
assert.match(taravilleInvoice, /10,000\.00.*หักเครดิต.*-2,500\.00.*เจ็ดพันห้าร้อยบาทถ้วน.*ยอดต้องชำระ.*7,500\.00.*ผู้ออกเอกสาร/);
assert.doesNotMatch(taravilleInvoice, /ผู้รับเงิน|วิธีชำระ|เรียกเก็บเงินตามเช็ค/, "An invoice never reads as money received");
const issuedReceipt = renderToStaticMarkup(createElement(receiptPaper.ReceiptPaper, {
  issuer: { legal_name: "Synthetic issuer", address: "Synthetic office", contact: "", tax_id: "0000000000000", payment_accounts: [], payment_contact: "" },
  customer: { full_name: "<script>", salesperson: "Synthetic salesperson" }, number: "TEST-R1", date: "2026-11-09", paidDate: "2026-11-08",
  receiverName: "Synthetic receiver", method: "transfer", label: "ค่าออกแบบ", description: "งวดที่ 1", amountCents: "1000001", isInstalment: true,
  notice: "ยกเลิกเอกสาร", replacement: "ออกแทนใบเสร็จเลขที่ TEST-R0",
}));
assert.match(issuedReceipt, /data-issued="true"/);
assert.match(issuedReceipt, /TEST-R1/);
assert.match(issuedReceipt, /รับเงินจริง 8\/11\/2569/);
assert.match(issuedReceipt, /data-checked="true"[^>]*><span[^>]*>✓<\/span>โอน/);
assert.match(issuedReceipt, /หนึ่งหมื่นบาทหนึ่งสตางค์/);
assert.match(issuedReceipt, /<td>1\.00<\/td><td>งวด<\/td><td>10,000\.01/);
assert.match(issuedReceipt, /ยกเลิกเอกสาร/);
assert.match(issuedReceipt, /TEST-R0/);
assert.match(issuedReceipt, /&lt;script&gt;/);
assert.match(issuedReceipt, /ผู้อนุมัติ.*ผู้รับเงิน.*Synthetic receiver/);
const issuedInvoice = renderToStaticMarkup(createElement(receiptPaper.ReceiptPaper, {
  customer: { full_name: "Synthetic customer" }, number: "TEST-I1", date: "2026-11-09", label: "งานก่อสร้าง", amountCents: "750000",
  invoice: { dueDate: "2026-12-09", grossCents: "1000000", creditCents: "250000", acceptanceDate: "2026-11-09" },
}, createElement("p", null, "ยอดสุทธิหลังปรับ")));
assert.match(issuedInvoice, /วันครบกำหนด<\/dt><dd><strong>9\/12\/2569/);
assert.match(issuedInvoice, /หักเครดิตจากเงินที่รับไว้<\/td><td>2,500\.00/);
assert.match(issuedInvoice, /ยอดต้องชำระตามเอกสาร<\/span><strong>7,500\.00 บาท/);
assert.match(issuedInvoice, /เจ็ดพันห้าร้อยบาทถ้วน/);
assert.match(issuedInvoice, /ยอดสุทธิหลังปรับ/);
assert.doesNotMatch(issuedInvoice, /ผู้รับเงิน|วิธีชำระ/);
console.log("PASS: invoices and receipts typed on the paper, fixed design amount and due date, printed papers of both companies");

const { AcceptanceForm } = load("app/(backoffice)/sales/[id]/acceptance-form.tsx") as typeof import("../acceptance-form");
const acceptanceProps = { caseId: "case", identity: { id: "row", version: 1, requestId: "request" } };
const datedAcceptance = renderToStaticMarkup(createElement(AcceptanceForm, { ...acceptanceProps, requiresDate: true }));
assert.match(datedAcceptance, /<input(?=[^>]*name="acceptance_date")(?=[^>]*required="")[^>]*>/);
assert.match(datedAcceptance, /max="\d{4}-\d{2}-\d{2}"/);
assert.doesNotMatch(renderToStaticMarkup(createElement(AcceptanceForm, acceptanceProps)), /name="acceptance_date"/);
console.log("PASS: actual acceptance date entry, unchanged legacy date flow");
