import { issuerSettingsHref, billingNotePayloadSchema, nextBillingNoteSchema } from "@/lib/sales/billing-note";
import { todayInBangkok } from "@/lib/sales/date";
import { formatMoney } from "@/lib/sales/money";
import { paperCustomer } from "@/lib/sales/paper-customer";
import { salesBootstrap } from "@/lib/sales/queries";
import { cancelBillingNote, issueBillingNote } from "../../billing-note-actions";
import { SavedPaper } from "../../documents/[id]/saved-paper";
import { BillingNoteForm } from "./billing-note-form";
import { CancelInvoiceForm } from "./cancel-invoice-form";
import { loadBkpPanels } from "./paper-panels";
import { idOf, type TaskData } from "./task-data";

export async function IssueBillingNoteTask(data: TaskData) {
  const { sale, finance, agreement, isExecutive } = data;
  const { supabase, staff } = await salesBootstrap();
  const [read, panels] = await Promise.all([supabase.rpc("sales_next_billing_note", { p_case_id: sale.id }), loadBkpPanels(data)]);
  if (read.error) throw new Error("โหลดเลขใบวางบิลไม่ได้ กรุณาลองใหม่");
  const { year, next } = nextBillingNoteSchema.parse(read.data);
  // The company is changed where its accounts are, so all of it is kept in one place.
  const company = { title: "บริษัทและบัญชีรับเงิน", shut: { why: `มาจากหน้าตั้งค่าบริษัทผู้ออกเอกสาร${isExecutive ? "" : " ซึ่งผู้บริหารเป็นคนแก้"}`,
    page: isExecutive ? { href: issuerSettingsHref(sale.brand, sale.id), label: "ไปตั้งค่าบริษัท" } : undefined } };
  return <BillingNoteForm action={issueBillingNote.bind(null, idOf(sale))} issuer={finance?.issuer} customer={paperCustomer(sale, agreement)} year={year} next={next}
    date={todayInBangkok()} billerName={staff.full_name} panels={{ ...panels, company }} />;
}

export function CancelBillingNoteTask({ sale, row, saved }: TaskData) {
  if (!row || saved?.kind !== "billing_note") return null;
  const note = billingNotePayloadSchema.parse(saved.payload);
  return <CancelInvoiceForm action={cancelBillingNote.bind(null, idOf(sale, row))} paper={<SavedPaper doc={saved} isPreview />}
    title="ยกเลิกใบนี้ทั้งใบ" confirm={{ label: "ยืนยันยกเลิกใบวางบิล", tick: "ยืนยันยกเลิกใบวางบิลฉบับนี้" }}
    facts={[["เลขที่", saved.number], ["รายการ", note.items.map(item => item.title).join(", ")], ["จำนวนเงิน", `${formatMoney(note.amount_cents)} บาท`]]}
    effect="เลขเดิมเก็บไว้ในประวัติเป็น “ยกเลิก” และออกใบใหม่ได้" />;
}
