import { useId } from "react";
import { formatMoney } from "@/lib/sales/money";
import { ActionForm } from "@/app/(backoffice)/walkin/action-form";
import { cancelInvoice, issueInvoice, issuePointInvoice } from "../../agreement-actions";
import { correctPayment, correctReceipt, preparePayment, withdrawPayment } from "../../money-actions";
import { EvidenceUpload } from "../../evidence-upload";
import { PaymentPaper } from "./payment-paper";
import { AcceptanceForm } from "../acceptance-form";
import { checkRowClass } from "@/components/check-row";
import { isBookingDue, isBookingPaid } from "@/lib/sales/reservation-models";
import { idOf, type TaskData } from "./task-data";
import { noticeClass } from "@/components/notice";
import { Status } from "@/components/status";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

/** ADR 0091: for Taraville, someone allowed to confirm money and issue receipts receives it in one step. */
export const receivesNow = ({ sale, finance }: Pick<TaskData, "sale" | "finance">) => sale.brand === "TARAVILLE" && finance?.issuer_ready === true
  && ["financial.prepare", "financial.confirm", "receipt.issue"].every(key => sale.permissions[key]);

export function PreparePaymentTask({ sale, finance, reservation }: TaskData) {
  // Money of the wrong kind would not count toward the booking the sale contract waits for.
  const isWaitingForBooking = sale.status === "reserved" && isBookingDue(reservation) && !isBookingPaid(reservation);
  const kindOptions = [
    ...(sale.brand === "TARAVILLE" && sale.status === "reserved" ? [{ value: "booking", label: "เงินจอง" }] : []),
    { value: "unallocated", label: "เงินเข้าที่ยังไม่ระบุงวด" },
  ];
  return <>
    {sale.brand === "BAAN_KUNAPAP" && <p className="text-sm text-muted-foreground">รับค่าออกแบบผ่านบิลรายงวดในหน้าการเงิน</p>}
    {sale.brand === "TARAVILLE" && sale.status === "reserved" && <p className="text-sm text-muted-foreground">ก่อนเตรียมรับเงินจอง ให้บันทึกยอดจองในสรุปการจองของแปลงและราคาปัจจุบัน</p>}
    <PaymentPaper brand={sale.brand} mode="receipt" issuer={finance?.issuer} plot={finance?.plot} action={preparePayment.bind(null, idOf(sale, sale.id, finance?.version))} caseId={sale.id}
      customerPhone={sale.customer_snapshot?.phone} salesperson={sale.customer_snapshot?.salesperson}
      customerName={sale.customer_name} customerAddress={sale.customer_snapshot?.address} label="เงินเข้าที่ยังไม่ระบุงวด"
      amountCents="0" amountEditable kindOptions={kindOptions} initialKind={isWaitingForBooking ? "booking" : "unallocated"} description=""
      hiddenFields={{ invoice_id: "" }} isReceiveNow={receivesNow({ sale, finance })} finalLabel="ส่งรายการรับเงินเพื่อตรวจยืนยัน" />
  </>;
}

export function PrepareInstalmentTask({ sale, finance, agreement, row }: TaskData) {
  const item = agreement?.instalments.find(candidate => candidate.id === row);
  if (!item) return null;
  return <PaymentPaper brand={sale.brand} mode="receipt" issuer={finance?.issuer} plot={finance?.plot} action={preparePayment.bind(null, idOf(sale, sale.id, finance?.version))} caseId={sale.id}
    customerPhone={sale.customer_snapshot?.phone} salesperson={sale.customer_snapshot?.salesperson}
    customerName={sale.customer_name} customerAddress={sale.customer_snapshot?.address} label={item.label}
    amountCents={item.balance?.outstanding_cents ?? item.net_cents} amountEditable
    hiddenFields={{ kind: "instalment", invoice_id: item.invoice_id ?? "", ...(item.invoice_id ? {} : { instalment_id: item.id }) }}
    isReceiveNow={receivesNow({ sale, finance })} finalLabel="ส่งรายการรับเงินเพื่อตรวจยืนยัน" />;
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

export function IssueInvoiceTask({ sale, finance, agreement, row }: TaskData) {
  const item = agreement?.instalments.find(candidate => candidate.id === row);
  if (!item) return null;
  const contract = agreement?.documents.find(doc => doc.id === item.contract_id);
  const hasAcceptanceDue = sale.brand === "BAAN_KUNAPAP" && item.needs_acceptance && contract?.payload.contract_paper?.payment_due_days === 30;
  if (hasAcceptanceDue && (!item.acceptance_date || !item.due_date)) return <p className={noticeClass}>ยังไม่มีวันที่ตรวจรับจริงและวันครบกำหนดของงวดนี้ กรุณาตรวจข้อมูลการตรวจรับก่อนออกบิล</p>;
  return <>
    {item.net_cents === "0" && <p className="text-sm text-muted-foreground">ชำระครบด้วยเครดิตเดิม ไม่รับเงินใหม่และไม่ออกใบเสร็จซ้ำ</p>}
    <PaymentPaper brand={sale.brand} mode="invoice" issuer={finance?.issuer} plot={finance?.plot} action={issueInvoice.bind(null, idOf(sale, item.id))} caseId={sale.id}
      customerName={sale.customer_name} customerAddress={sale.customer_snapshot?.address} label={item.label} amountCents={item.balance?.outstanding_cents ?? item.net_cents}
      customerPhone={sale.customer_snapshot?.phone} salesperson={sale.customer_snapshot?.salesperson}
      grossCents={item.gross_cents} creditCents={item.credit_cents} receivedCents={item.balance?.allocated_cents}
      fixedDueDate={hasAcceptanceDue ? item.due_date ?? undefined : undefined} acceptanceDate={hasAcceptanceDue ? item.acceptance_date ?? undefined : undefined}
      finalLabel={item.net_cents === "0" ? "บันทึกงวดที่ชำระครบด้วยเครดิตเดิม" : "ยืนยันออกใบแจ้งชำระ"} />
  </>;
}

/** The booking invoice stands on the reservation contract; the money is received as booking money. */
export function IssueBookingInvoiceTask({ sale, finance, reservation }: TaskData) {
  const gross = reservation?.summary?.booking_cents;
  if (!gross || !reservation) return null;
  return <PaymentPaper brand={sale.brand} mode="invoice" issuer={finance?.issuer} plot={finance?.plot} action={issuePointInvoice.bind(null, "booking", idOf(sale))} caseId={sale.id}
    customerPhone={sale.customer_snapshot?.phone} salesperson={sale.customer_snapshot?.salesperson}
    customerName={sale.customer_name} customerAddress={sale.customer_snapshot?.address} label="เงินจอง" grossCents={gross} receivedCents={reservation.booking_received_cents}
    amountCents={(BigInt(gross) - BigInt(reservation.booking_received_cents)).toString()} finalLabel="ยืนยันออกใบแจ้งชำระ" />;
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
