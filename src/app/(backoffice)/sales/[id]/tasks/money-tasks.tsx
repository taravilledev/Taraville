import { useId, type ComponentProps } from "react";
import { formatMoney } from "@/lib/sales/money";
import { ActionForm } from "@/app/(backoffice)/walkin/action-form";
import { cancelInvoice, issueInvoice, issuePointInvoice } from "../../agreement-actions";
import { correctPayment, correctReceipt, preparePayment, withdrawPayment } from "../../money-actions";
import { EvidenceUpload } from "../../evidence-upload";
import { PaymentPaper } from "./payment-paper";
import { InvoicePaper } from "./invoice-paper";
import { ReceivePaper } from "./receive-paper";
import { loadPaperPanels } from "./paper-panels";
import { AcceptanceForm } from "../acceptance-form";
import { checkRowClass } from "@/components/check-row";
import { isBookingDue, isBookingPaid } from "@/lib/sales/reservation-models";
import { idOf, type TaskData } from "./task-data";
import type { PanelSource } from "../../documents/[id]/paper-word";
import type { Panel } from "./use-paper-panels";
import { todayInBangkok } from "@/lib/sales/date";
import { noticeClass } from "@/components/notice";
import { Status } from "@/components/status";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

/** ADR 0091: for Taraville, someone allowed to confirm money and issue receipts receives it in one step. */
export const receivesNow = ({ sale, finance }: Pick<TaskData, "sale" | "finance">) => sale.brand === "TARAVILLE" && finance?.issuer_ready === true
  && ["financial.prepare", "financial.confirm", "receipt.issue"].every(key => sale.permissions[key]);

/** What every Taraville form prints besides the money itself. */
const paperProps = ({ sale, finance }: Pick<TaskData, "sale" | "finance">) => ({ issuer: finance?.issuer, plot: finance?.plot, houseName: finance?.house_name,
  customer: { full_name: sale.customer_name, address: sale.customer_snapshot?.address, phone: sale.customer_snapshot?.phone } });
type Forms = { data: TaskData; /** Where this paper's own rows come from, when that is not the contract. */ deal?: Panel };
async function panelsOf({ data, deal }: Forms): Promise<Record<PanelSource, Panel>> {
  const { panels } = await loadPaperPanels(data);
  return deal ? { ...panels, deal } : panels;
}
/** A Taraville receipt or invoice with the form behind every word it did not get here. */
export async function ReceiveOnPaper({ data, deal, ...form }: Forms & Pick<ComponentProps<typeof ReceivePaper>, "items" | "hiddenFields" | "downPlan" | "transferRows">) {
  const { sale, finance } = data;
  return <ReceivePaper {...paperProps(data)} {...form} caseId={sale.id} action={preparePayment.bind(null, idOf(sale, sale.id, finance?.version))} isReceiveNow={receivesNow(data)} panels={await panelsOf({ data, deal })} />;
}
export async function InvoiceOnPaper({ data, deal, ...form }: Forms & Omit<ComponentProps<typeof InvoicePaper>, keyof ReturnType<typeof paperProps> | "panels">) {
  return <InvoicePaper {...paperProps(data)} {...form} panels={await panelsOf({ data, deal })} />;
}

export function PreparePaymentTask(data: TaskData) {
  const { sale, finance, reservation } = data;
  if (sale.brand === "TARAVILLE") {
    const left = BigInt(reservation?.summary?.booking_cents ?? "0") - BigInt(reservation?.booking_received_cents ?? "0");
    const booking = { kind: "booking" as const, description: `เงินจองแปลง ${finance?.plot ?? ""}`.trim(), owed: left > BigInt(0) ? left.toString() : "0" };
    const other = { kind: "unallocated" as const, description: "", owed: "0" };
    // Money of the wrong kind would not count toward the booking the sale contract waits for.
    const isWaitingForBooking = isBookingDue(reservation) && !isBookingPaid(reservation);
    return <>
      {sale.status === "reserved" && !isBookingDue(reservation) && <p className="text-sm text-muted-foreground">ก่อนเตรียมรับเงินจอง ให้บันทึกยอดจองในสรุปการจองของแปลงและราคาปัจจุบัน</p>}
      <ReceiveOnPaper data={data} hiddenFields={{ invoice_id: "" }}
        items={sale.status !== "reserved" ? [other] : isWaitingForBooking ? [booking, other] : [other, booking]} />
    </>;
  }
  return <>
    <p className="text-sm text-muted-foreground">รับค่าออกแบบผ่านบิลรายงวดในหน้าการเงิน</p>
    <PaymentPaper brand={sale.brand} mode="receipt" action={preparePayment.bind(null, idOf(sale, sale.id, finance?.version))} caseId={sale.id}
      customerPhone={sale.customer_snapshot?.phone} salesperson={sale.customer_snapshot?.salesperson}
      customerName={sale.customer_name} customerAddress={sale.customer_snapshot?.address} label="เงินเข้าที่ยังไม่ระบุงวด"
      amountCents="0" amountEditable kindOptions={[{ value: "unallocated", label: "เงินเข้าที่ยังไม่ระบุงวด" }]} description=""
      hiddenFields={{ invoice_id: "" }} finalLabel="ส่งรายการรับเงินเพื่อตรวจยืนยัน" />
  </>;
}

export function PrepareInstalmentTask(data: TaskData) {
  const { sale, finance, agreement, row } = data;
  const item = agreement?.instalments.find(candidate => candidate.id === row);
  if (!item) return null;
  const owed = item.balance?.outstanding_cents ?? item.net_cents;
  const target = { invoice_id: item.invoice_id ?? "", ...(item.invoice_id ? {} : { instalment_id: item.id }) };
  if (sale.brand === "TARAVILLE") return <ReceiveOnPaper data={data} items={[{ kind: "instalment", description: item.label, owed }]} hiddenFields={target} />;
  return <PaymentPaper brand={sale.brand} mode="receipt" action={preparePayment.bind(null, idOf(sale, sale.id, finance?.version))} caseId={sale.id}
    customerPhone={sale.customer_snapshot?.phone} salesperson={sale.customer_snapshot?.salesperson}
    customerName={sale.customer_name} customerAddress={sale.customer_snapshot?.address} label={item.label}
    amountCents={owed} amountEditable
    hiddenFields={{ kind: "instalment", ...target }} finalLabel="ส่งรายการรับเงินเพื่อตรวจยืนยัน" />;
}

export function WithdrawPaymentTask({ sale, finance, row }: Pick<TaskData, "sale" | "finance" | "row">) {
  const id = useId();
  return <ActionForm action={withdrawPayment.bind(null, idOf(sale, row ?? "", finance?.version ?? 0))} label="ถอนรายการรับเงิน">
    <Field><FieldLabel htmlFor={`${id}-reason`}>เหตุผล</FieldLabel><Textarea id={`${id}-reason`} name="reason" maxLength={1000} required /></Field>
    <label className={checkRowClass}><input type="checkbox" name="confirmed" required />ยืนยันถอนรายการนี้จากคิวรอตรวจ</label>
  </ActionForm>;
}

/** One question: what is wrong with this receipt. Each answer is its own form, both visible. */
export function FixReceiptTask({ sale, finance, row }: TaskData) {
  const id = useId();
  const doc = finance?.documents.find(candidate => candidate.id === row);
  if (!doc) return null;
  const can = sale.permissions;
  const canReplace = can["receipt.cancel"] && (doc.state === "issued" || can["receipt.issue"]);
  const isDesignBillReceipt = finance?.design_bills.some(bill => bill.receipt_document_id === doc.id);
  const canAmount = !isDesignBillReceipt && doc.state === "issued" && ["financial.prepare", "financial.confirm", "receipt.cancel", "receipt.issue"].every(key => can[key]);
  return <>
    <p>ใบเสร็จ {doc.number}{doc.state === "cancelled" && <> · <Status tone="inactive">ยกเลิกแล้ว</Status></>}</p>
    {canReplace && <section><h3>เอกสารผิด: ยกเลิกหรือออกทดแทน</h3>
      <ActionForm action={correctReceipt.bind(null, idOf(sale, doc.id))} label="บันทึกการแก้ไขใบเสร็จ">
        <p>ยอดรับเงินจริงและยอดจัดสรรจะคงเดิม</p>
        <Field><FieldLabel htmlFor={`${id}-reason`}>เหตุผล</FieldLabel><Textarea id={`${id}-reason`} name="reason" maxLength={1000} required /></Field>
        {can["receipt.issue"] && <Field>
          <FieldLabel htmlFor={`${id}-description`}>รายละเอียดในใบเสร็จทดแทน</FieldLabel>
          <Textarea id={`${id}-description`} aria-describedby={doc.state === "issued" ? `${id}-description-hint` : undefined} name="description" maxLength={1000} required={doc.state === "cancelled"} />
          {doc.state === "issued" && <FieldDescription id={`${id}-description-hint`}>เว้นว่างเพื่อยกเลิกใบเสร็จอย่างเดียว</FieldDescription>}
        </Field>}
        <label className={checkRowClass}><input type="checkbox" name="confirmed" required />ยืนยันการแก้ไขเอกสารฉบับนี้</label>
      </ActionForm></section>}
    {canAmount && <section><h3>ยอดรับจริงที่บันทึกผิด</h3>
      <ActionForm action={correctPayment.bind(null, idOf(sale, doc.id))} label="ยืนยันยอดรับจริงที่ถูกต้อง">
        <Field><FieldLabel htmlFor={`${id}-amount`}>ยอดที่รับจริง (บาท)</FieldLabel><Input id={`${id}-amount`} name="amount" inputMode="decimal" required /></Field>
        <Field><FieldLabel htmlFor={`${id}-reason`}>เหตุผล</FieldLabel><Textarea id={`${id}-reason`} name="reason" maxLength={1000} required /></Field>
        <EvidenceUpload caseId={sale.id} category="payment" />
        <label className={checkRowClass}><input type="checkbox" name="confirmed" required />ตรวจสอบหลักฐานยอดรับจริงแล้ว รายการนี้เป็นการแก้บันทึก</label>
      </ActionForm></section>}
  </>;
}

export function IssueInvoiceTask(data: TaskData) {
  const { sale, agreement, row } = data;
  const item = agreement?.instalments.find(candidate => candidate.id === row);
  if (!item) return null;
  const contract = agreement?.documents.find(doc => doc.id === item.contract_id);
  const hasAcceptanceDue = sale.brand === "BAAN_KUNAPAP" && item.needs_acceptance && contract?.payload.contract_paper?.payment_due_days === 30;
  if (hasAcceptanceDue && (!item.acceptance_date || !item.due_date)) return <p className={noticeClass}>ยังไม่มีวันที่ตรวจรับจริงและวันครบกำหนดของงวดนี้ กรุณาตรวจข้อมูลการตรวจรับก่อนออกบิล</p>;
  if (sale.brand === "TARAVILLE") return <InvoiceOnPaper data={data} action={issueInvoice.bind(null, idOf(sale, item.id))} label={item.label}
    amountCents={item.balance?.outstanding_cents ?? item.net_cents} grossCents={item.gross_cents} creditCents={item.credit_cents} receivedCents={item.balance?.allocated_cents}
    suggestedDueDate={item.plan_date ?? undefined} />;
  return <>
    {item.net_cents === "0" && <p className="text-sm text-muted-foreground">ชำระครบด้วยเครดิตเดิม ไม่รับเงินใหม่และไม่ออกใบเสร็จซ้ำ</p>}
    <PaymentPaper brand={sale.brand} mode="invoice" action={issueInvoice.bind(null, idOf(sale, item.id))} caseId={sale.id}
      customerName={sale.customer_name} customerAddress={sale.customer_snapshot?.address} label={item.label} amountCents={item.balance?.outstanding_cents ?? item.net_cents}
      customerPhone={sale.customer_snapshot?.phone} salesperson={sale.customer_snapshot?.salesperson}
      grossCents={item.gross_cents} creditCents={item.credit_cents} receivedCents={item.balance?.allocated_cents}
      fixedDueDate={hasAcceptanceDue ? item.due_date ?? undefined : undefined} acceptanceDate={hasAcceptanceDue ? item.acceptance_date ?? undefined : undefined}
      finalLabel={item.net_cents === "0" ? "บันทึกงวดที่ชำระครบด้วยเครดิตเดิม" : "ยืนยันออกใบแจ้งชำระ"} />
  </>;
}

/** The booking invoice stands on the reservation contract; the money is received as booking money. */
export function IssueBookingInvoiceTask(data: TaskData) {
  const { sale, reservation } = data;
  const gross = reservation?.summary?.booking_cents, agreed = reservation?.last_summary?.booking_date;
  if (!gross || !reservation) return null;
  // The day agreed on the booking summary, while it is still to come.
  return <InvoiceOnPaper data={data} suggestedDueDate={typeof agreed === "string" && agreed >= todayInBangkok() ? agreed : undefined} action={issuePointInvoice.bind(null, "booking", idOf(sale))} label="เงินจอง" grossCents={gross}
    receivedCents={reservation.booking_received_cents} amountCents={(BigInt(gross) - BigInt(reservation.booking_received_cents)).toString()} />;
}

export function CancelInvoiceTask({ sale, agreement, reservation, row }: TaskData) {
  const id = useId();
  const items = agreement?.instalments.filter(item => item.invoice_document_id === row && item.can_cancel_invoice) ?? [];
  const booking = reservation?.booking_invoice?.document_id === row && reservation?.booking_invoice?.can_cancel ? reservation.booking_invoice : null;
  if (!row || (!items.length && !booking)) return null;
  const owed = booking ? booking.outstanding_cents : items.reduce((sum, item) => sum + BigInt(item.balance?.outstanding_cents ?? item.net_cents), BigInt(0)).toString();
  return <ActionForm action={cancelInvoice.bind(null, idOf(sale, row))} label="ยืนยันยกเลิกใบแจ้งชำระ">
    <p>{booking ? `เงินจอง ${booking.number}` : items.map(item => item.label).join(", ")} · ค้างชำระ {formatMoney(owed)} บาท</p>
    <p className="text-sm text-muted-foreground">เลขเดิมเก็บไว้ในประวัติเป็น “ยกเลิก” เงินที่รับไว้แล้วไม่เปลี่ยน และออกใบใหม่ได้</p>
    <Field><FieldLabel htmlFor={`${id}-reason`}>เหตุผลที่ยกเลิก</FieldLabel><Textarea id={`${id}-reason`} name="reason" maxLength={1000} required /></Field>
    <label className={checkRowClass}><input type="checkbox" name="confirmed" required />ยืนยันยกเลิกใบแจ้งชำระฉบับนี้</label>
  </ActionForm>;
}

export function AcceptanceTask({ sale, agreement, work, row }: Pick<TaskData, "sale" | "agreement" | "work" | "row">) {
  const item = agreement?.instalments.find(candidate => candidate.id === row);
  const contract = agreement?.documents.find(doc => doc.id === item?.contract_id);
  const requiresDate = contract?.payload.contract_paper?.payment_due_days === 30 || !!work?.find(item => item.id === row)?.requires_acceptance_date;
  return <AcceptanceForm caseId={sale.id} identity={idOf(sale, row)} requiresDate={requiresDate} />;
}
