import { useId } from "react";
import { ActionForm } from "@/app/(backoffice)/walkin/action-form";
import { formatMoney } from "@/lib/sales/money";
import { moneyInHand } from "@/lib/sales/adjustment-draft";
import { formatDate, todayInBangkok } from "@/lib/sales/date";
import { changeReservedUnit, saveAdjustment, saveReservation } from "../../adjustment-actions";
import { decideRefund, payRefund, requestRefund } from "../../refund-actions";
import { adjustmentTitle, type PaperHead } from "../../documents/[id]/adjustment-paper";
import { EvidenceUpload } from "../../evidence-upload";
import { AmendForm } from "./amend-form";
import { CloseForm } from "./close-form";
import { checkRowClass } from "@/components/check-row";
import { idOf, type TaskData } from "./task-data";
import { noticeClass } from "@/components/notice";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";

const Effect = ({ children }: { children: string }) => <p className={noticeClass} role="note">{children}</p>;

export function ChangeUnitTask({ sale, reservation, formId }: TaskData & { formId?: string }) {
  const id = useId();
  return <ActionForm id={formId} action={changeReservedUnit.bind(null, idOf(sale))} label="ยืนยันเปลี่ยนแปลงที่จอง">
    <Effect>แปลงเดิมจะถูกปล่อย และแปลงใหม่จะถูกกันไว้ให้ลูกค้ารายนี้</Effect>
    <Field><FieldLabel htmlFor={`${id}-unit`}>แปลงใหม่</FieldLabel><NativeSelect id={`${id}-unit`} name="unit" required defaultValue=""><option value="" disabled>เลือกแปลง</option>
      {(reservation?.options ?? []).map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
    </NativeSelect></Field>
    {sale.status === "contracted"
      ? <Field><FieldLabel htmlFor={`${id}-signed_agreement`}>ข้อตกลงเปลี่ยนแปลงที่ลงนามแล้ว</FieldLabel><Textarea id={`${id}-signed_agreement`} aria-describedby={`${id}-signed_agreement-hint`} name="signed_agreement" maxLength={100000} required /><FieldDescription id={`${id}-signed_agreement-hint`}>หากต้องแก้ยอด ให้บันทึกข้อตกลงแก้ไขยอดงวดแยก</FieldDescription></Field>
      : <Field><FieldLabel htmlFor={`${id}-price`}>ราคาสุทธิที่ตกลงใหม่ (บาท)</FieldLabel><Input id={`${id}-price`} name="price" inputMode="decimal" required /></Field>}
    <Field><FieldLabel htmlFor={`${id}-reason`}>เหตุผล</FieldLabel><Textarea id={`${id}-reason`} name="reason" maxLength={1000} required /></Field>
    <EvidenceUpload caseId={sale.id} category="agreement" />
    <label className={checkRowClass}><input type="checkbox" name="confirmed" required />ตรวจสอบข้อตกลงกับลูกค้าแล้ว</label>
  </ActionForm>;
}

const headOf = ({ sale, finance }: TaskData, kind: "amendment" | "closeout"): PaperHead | null => finance?.issuer ? { issuer: finance.issuer, title: adjustmentTitle(kind, sale.brand),
  date: todayInBangkok(), customer: { full_name: sale.customer_name, address: sale.customer_snapshot?.address, phone: sale.customer_snapshot?.phone } } : null;

export function AmendTask(data: TaskData) {
  const { sale, agreement } = data;
  // Transfer-day charges are set on their own page; the database refuses an amendment that lists them.
  const rows = agreement?.instalments.filter(row => row.is_active && row.charge_kind === "house") ?? [];
  return <AmendForm action={saveAdjustment.bind(null, "amend", idOf(sale))} caseId={sale.id} head={headOf(data, "amendment")}
    contractId={agreement?.documents.find(doc => doc.kind === "contract" && doc.state === "signed")?.id}
    instalments={rows.map(({ id, label, gross_cents, credit_cents }) => ({ id, label, gross_cents, credit_cents }))} />;
}

export function CloseTask(data: TaskData) {
  const { sale, finance } = data, pending = finance?.pending ?? [];
  return <CloseForm action={saveAdjustment.bind(null, "close", idOf(sale))} caseId={sale.id} head={headOf(data, "closeout")} isTaraville={sale.brand === "TARAVILLE"}
    received={finance && moneyInHand(finance.payments)} plot={finance?.plot ?? undefined}
    waiting={{ count: pending.length, cents: pending.reduce((sum, payment) => sum + BigInt(payment.amount_cents), BigInt(0)).toString() }} />;
}

export function ReleaseTask({ sale, formId }: TaskData & { formId?: string }) {
  const id = useId();
  return <ActionForm id={formId} action={saveReservation.bind(null, "release", idOf(sale))} label="ปล่อยแปลง">
    <Effect>แปลงจะเปิดให้ลูกค้ารายอื่นจองได้ทันที</Effect>
    <Field><FieldLabel htmlFor={`${id}-reason`}>เหตุผล</FieldLabel><Textarea id={`${id}-reason`} name="reason" required maxLength={1000} /></Field>
    <label className={checkRowClass}><input type="checkbox" name="confirmed" required />ยืนยันเปิดแปลงให้ลูกค้ารายอื่นจองได้</label>
  </ActionForm>;
}

export function RequestRefundTask({ sale, finance, formId }: Pick<TaskData, "sale" | "finance"> & { formId?: string }) {
  const id = useId();
  return <ActionForm id={formId} action={requestRefund.bind(null, idOf(sale))} label="ส่งคำขอคืนเงิน"><div className="grid grid-cols-2 gap-4 max-[640px]:grid-cols-1">
    <p className="text-sm text-muted-foreground col-span-full">คำขอและการอนุมัติยังไม่ใช่การจ่ายคืน ต้องมีผู้ใช้อีกคนอนุมัติก่อน แล้วผู้มีสิทธิ์จ่ายคืนบันทึกการจ่ายจริงพร้อมหลักฐาน เงินที่เป็นเครดิตสัญญาแล้วต้องแก้ข้อตกลงเครดิตก่อนจ่ายคืน</p>
    <Field className="col-span-full"><FieldLabel htmlFor={`${id}-payment_id`}>คืนจากยอดรับ</FieldLabel><NativeSelect id={`${id}-payment_id`} name="payment_id" required defaultValue="">
      <option value="" disabled>เลือกยอดรับ</option>
      {(finance?.payments ?? []).map(payment => <option key={payment.id} value={payment.id}>
        {formatMoney(payment.amount_cents)} บาท · {formatDate(payment.paid_date)} · คืนแล้ว {formatMoney(payment.totals.refunded_cents)} · รอดำเนินการ {formatMoney(payment.totals.reserved_refund_cents)}
      </option>)}
    </NativeSelect></Field>
    <Field><FieldLabel htmlFor={`${id}-amount`}>ยอดขอคืน (บาท)</FieldLabel><Input id={`${id}-amount`} name="amount" inputMode="decimal" required /></Field>
    <Field><FieldLabel htmlFor={`${id}-reason`}>เหตุผลและข้อตกลงคืนเงิน</FieldLabel><Textarea id={`${id}-reason`} name="reason" maxLength={3000} required /></Field>
  </div></ActionForm>;
}

/** In a drawer the request is read here; its own page shows it beside the form. */
export function DecideRefundTask({ sale, refunds, staffId, row, isDrawer, formId }: Pick<TaskData, "sale" | "refunds" | "staffId" | "row"> & { isDrawer?: boolean; formId?: string }) {
  const id = useId();
  const refund = refunds.find(item => item.id === row);
  if (!refund) return null;
  const mine = refund.requested_by === staffId;
  return <ActionForm id={formId} action={decideRefund.bind(null, idOf(sale, refund.id))} label={mine ? "ถอนคำขอคืนเงิน" : "บันทึกผลพิจารณา"}>
    {isDrawer && <><p>{formatMoney(refund.amount_cents)} บาท · {refund.requested_by_name}</p><p>{refund.reason}</p></>}
    {mine ? <input type="hidden" name="decision" value="withdrawn" /> : <Field><FieldLabel htmlFor={`${id}-decision`}>ผลพิจารณา</FieldLabel><NativeSelect id={`${id}-decision`} name="decision"><option value="approved">อนุมัติ</option><option value="rejected">ไม่อนุมัติ</option></NativeSelect></Field>}
    <Field><FieldLabel htmlFor={`${id}-note`}>เหตุผลประกอบ</FieldLabel><Textarea id={`${id}-note`} name="note" maxLength={3000} required /></Field>
  </ActionForm>;
}

export function PayRefundTask({ sale, refunds, row, isDrawer, formId }: Pick<TaskData, "sale" | "refunds" | "row"> & { isDrawer?: boolean; formId?: string }) {
  const id = useId();
  const refund = refunds.find(item => item.id === row);
  if (!refund) return null;
  return <ActionForm id={formId} action={payRefund.bind(null, idOf(sale, refund.id))} label="ยืนยันจ่ายคืนเงินจริง">
    {isDrawer && <p>{formatMoney(refund.amount_cents)} บาท · อนุมัติแล้ว</p>}
    <div className="grid grid-cols-2 gap-4 max-[640px]:grid-cols-1"><Field><FieldLabel htmlFor={`${id}-paid_date`}>วันที่จ่ายเงินจริง</FieldLabel><Input id={`${id}-paid_date`} type="date" name="paid_date" required /></Field>
      <Field><FieldLabel htmlFor={`${id}-method`}>วิธีจ่าย</FieldLabel><NativeSelect id={`${id}-method`} name="method"><option value="transfer">โอนเงิน</option><option value="cash">เงินสด</option><option value="cheque">เช็คที่เรียกเก็บแล้ว</option></NativeSelect></Field><EvidenceUpload caseId={sale.id} category="refund" /></div>
    <label className={checkRowClass}><input type="checkbox" name="funds_confirmed" required />ตรวจสอบว่าจ่ายเงินจริงตามยอดอนุมัติและมีหลักฐานแล้ว</label>
  </ActionForm>;
}
