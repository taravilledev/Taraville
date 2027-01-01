import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { loadWith } from "../../../../lib/load-for-check.mjs";

const load = loadWith({ "next/image": { default: ({ src, alt }: { src: string; alt: string }) => createElement("img", { src, alt }) } });
const { BillingNoteCard } = load("app/(backoffice)/sales/[id]/billing-note-card.tsx") as typeof import("./billing-note-card");
const { SavedBillingNote } = load("app/(backoffice)/sales/documents/[id]/billing-note-paper.tsx") as typeof import("../documents/[id]/billing-note-paper");
const { availableTasks } = load("lib/sales/tasks.ts") as typeof import("../../../../lib/sales/tasks");
const { billingNoteReadiness } = load("lib/sales/billing-note.ts") as typeof import("../../../../lib/sales/billing-note");
const { financialSchema, savedDocumentSchema } = load("lib/sales/financial-models.ts") as typeof import("../../../../lib/sales/financial-models");

type Data = Parameters<typeof BillingNoteCard>[0]["data"];
const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const account = { bank: "ธนาคารตัวอย่าง", account_name: "Synthetic", account_number: "000-0-00000-1" };
const issuer = { legal_name: "Synthetic Co.", address: "Synthetic address", tax_id: "0000000000000", contact: "000-000-0000" };
const note = (n: number, state: string, item_count = 1) => ({ id: id(n), kind: "billing_note", number: `INV70-000${n}`, state, document_date: "2027-01-15", amount_cents: "6000000", first_item_title: "หลังคาโรงรถ", item_count });
const old = { case_id: id(1), version: 1, issuer_ready: true, can_change_design: false, design_plan: null, design_bills: [], design_legacy_received_cents: "0", design_legacy_has_payments: false, pending: [], payments: [], documents: [], issuer };
// The app goes out before the database is upgraded: a read without the new keys still opens.
assert.equal(financialSchema.parse(old).issuer?.payment_accounts.length, 0);

type Case = { status?: "reserved" | "contracted" | "cancelled"; canIssue?: boolean; isIssuerReady?: boolean; accounts?: object[]; notes?: object[]; isExecutive?: boolean };
function card({ status = "contracted", canIssue = true, isIssuerReady = true, accounts = [account], notes = [], isExecutive = false }: Case = {}) {
  const can = { "billing.issue": canIssue, "financial.view": true };
  const finance = financialSchema.parse({ ...old, issuer_ready: isIssuerReady, issuer: isIssuerReady ? { ...issuer, payment_accounts: accounts } : null, documents: notes });
  const tasks = availableTasks({ brand: "BAAN_KUNAPAP", status, can, canAssign: false, design: {}, pendingPaymentIds: [], receipts: [], quotations: [], contracts: [], instalments: [], workAcceptance: [], refunds: [],
    isBillingNoteReady: billingNoteReadiness({ status, isIssuerReady, accountCount: accounts.length }).every(need => need.isDone),
    billingNoteIds: finance.documents.filter(doc => doc.state === "issued").map(doc => doc.id) } as unknown as Parameters<typeof availableTasks>[0]);
  const data = { sale: { id: id(1), status, brand: "BAAN_KUNAPAP", permissions: can }, finance, tasks } as unknown as Data;
  return renderToStaticMarkup(createElement(BillingNoteCard, { data, isExecutive }));
}
const issueLink = /tasks?\/issue-billing-note|task=issue-billing-note/;
const settings = `/sales/settings/issuers?brand=BAAN_KUNAPAP&amp;case=${id(1)}`;

const empty = card();
assert.match(empty, /โครงการนี้ยังไม่มีใบวางบิลงานเพิ่ม/);
assert.match(empty, issueLink);

const listed = card({ notes: [note(5, "issued", 2), note(4, "cancelled")] });
assert.match(listed, issueLink);
assert.match(listed, /หลังคาโรงรถ และอีก 1 รายการ/);
assert.match(listed, /<details><summary[^>]*>ใบที่ยกเลิก \(1\)/);
assert.equal(listed.match(/cancel-billing-note/g)?.length, 1, "only the note in force can be cancelled");

const cancelled = card({ status: "cancelled", accounts: [], notes: [note(5, "issued")] });
assert.match(cancelled, /โครงการนี้ยกเลิกแล้ว จึงออกใบใหม่ไม่ได้/);
assert.doesNotMatch(cancelled, issueLink);
assert.match(cancelled, /cancel-billing-note/);
assert.match(cancelled, /เปิดดูและพิมพ์/);

const noRight = card({ canIssue: false, notes: [note(5, "issued")] });
assert.match(noRight, /บัญชีของคุณออกใบวางบิลไม่ได้/);
assert.match(noRight, /เปิดดูและพิมพ์/);
assert.doesNotMatch(noRight, issueLink);
assert.doesNotMatch(noRight, /cancel-billing-note/);

const nothing = card({ status: "reserved", isIssuerReady: false, accounts: [], isExecutive: true });
assert.match(nothing, /ขาดอีก 3 อย่าง/);
assert.equal(nothing.split(settings).length - 1, 2);
assert.match(nothing, /tab=contract/);
assert.doesNotMatch(nothing, issueLink);
const staff = card({ accounts: [] });
assert.match(staff, /ขาดอีก 1 อย่าง/);
assert.equal(staff.match(/ครบแล้ว/g)?.length, 2, "all three are listed");
assert.match(staff, /ผู้บริหารเป็นคนใส่/);
assert.ok(!staff.includes(settings), "staff cannot open the settings");

const doc = savedDocumentSchema.parse({ id: id(5), case_id: id(1), brand: "BAAN_KUNAPAP", kind: "billing_note", number: "INV70-0005", state: "issued", document_date: "2027-01-15", revision: 1, cancelled_at: null, cancel_reason: null,
  issuer_snapshot: { ...issuer, signer_name: "", brand: "BAAN_KUNAPAP", payment_accounts: [account], payment_contact: "คุณสมหญิง 000-000-0000" },
  customer_snapshot: { full_name: "คุณสมชาย ตัวอย่าง", address: "Synthetic", phone: "000-000-0000", tax_id: "9999999999999" },
  payload: { category: "รับสร้างบ้าน", instalment_from: null, instalment_to: null, payment_condition: "ชำระ ณ วันที่ได้รับใบวางบิล", seller_name: "", seller_phone: "", amount_cents: "6000000", biller_name: "Synthetic biller", is_synthetic: true,
    items: [{ title: "หลังคาโรงรถ", detail: "- โครงเหล็ก\nกระเบื้อง", amount_cents: "4200000", remark: "" }, { title: "รั้ว", detail: "", amount_cents: "1800000", remark: "" }] } });
const paper = renderToStaticMarkup(createElement(SavedBillingNote, { doc }));
assert.match(paper, /ติดต่อเรื่องการชำระเงิน<br\/>คุณสมหญิง <span[^>]*>000-000-0000<\/span>/, "the contact has its own line and its phone number stays whole");
for (const text of ["INV70-0005", "คุณสมชาย ตัวอย่าง", "- โครงเหล็ก\n- กระเบื้อง", "60,000.00", "หกหมื่นบาทถ้วน", "000-0-00000-1", "Synthetic biller", "2570", "9999999999999"]) assert.ok(paper.includes(text), text);
assert.doesNotMatch(paper, /<input|<button/, "nothing to fill in on an issued note");
console.log("Billing note card: five states, who may open what, and the paper of an issued note");
