import { useId } from "react";
import Link from "next/link";
import { Notice } from "@/components/notice";
import { buttonVariants } from "@/components/ui/button";
import { taskHref } from "@/lib/sales/tasks";
import { ActionForm } from "@/app/(backoffice)/walkin/action-form";
import { formatMoney } from "@/lib/sales/money";
import { addDownPayment, changeDownPlan, setTransferAmount } from "../../transfer-actions";
import { preparePayment } from "../../money-actions";
import { issuePointInvoice } from "../../agreement-actions";
import { transferDay, transferDayLabel } from "@/lib/sales/transfer-day";
import { downPlan, earlierUnpaid, houseOutstanding } from "@/lib/sales/down-plan";
import { todayInBangkok } from "@/lib/sales/date";
import { receivesNow } from "./money-tasks";
import { PaymentPaper } from "./payment-paper";
import { OverLoanTaxFields } from "./over-loan-tax-fields";
import { idOf, type TaskData } from "./task-data";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";

const balanceOf = (agreement: TaskData["agreement"]) => (agreement?.instalments ?? [])
  .filter(row => row.is_active && row.charge_kind === "house").sort((a, b) => b.position - a.position)[0];

// Satang to what the amount field accepts; nothing charged stays blank.
const amount = (value: string | null | undefined) => value && value !== "0" ? formatMoney(value).replaceAll(",", "") : "";

export function AddDownPaymentTask({ sale, agreement }: TaskData) {
  const id = useId();
  const balance = balanceOf(agreement);
  return <ActionForm action={addDownPayment.bind(null, idOf(sale))} label="เพิ่มงวดดาวน์">
    <p>ยอดคงเหลือตอนนี้ {formatMoney(balance?.net_cents ?? "0")} บาท งวดใหม่จะหักจากยอดนี้ ราคาบ้านรวมไม่เปลี่ยน</p>
    <Field><FieldLabel htmlFor={`${id}-amount`}>ยอดงวดดาวน์ (บาท)</FieldLabel><Input id={`${id}-amount`} name="amount" inputMode="decimal" required /></Field>
  </ActionForm>;
}

export function ReceiveDownPaymentTask({ sale, finance, agreement }: TaskData) {
  const plan = downPlan(agreement?.instalments ?? [], todayInBangkok());
  if (!plan) return null;
  return <PaymentPaper brand={sale.brand} mode="receipt" issuer={finance?.issuer} plot={finance?.plot} action={preparePayment.bind(null, idOf(sale, sale.id, finance?.version))} caseId={sale.id}
    customerPhone={sale.customer_snapshot?.phone} salesperson={sale.customer_snapshot?.salesperson}
    customerName={sale.customer_name} customerAddress={sale.customer_snapshot?.address} label="เงินดาวน์" amountCents="0" amountEditable
    downPlan={{ unpaid: plan.rows.filter(row => row.outstanding > BigInt(0)).map(row => ({ number: row.number, outstanding: row.outstanding.toString() })), late: plan.late.toString() }}
    hiddenFields={{ kind: "instalment", invoice_id: "", is_down: "true" }} isReceiveNow={receivesNow({ sale, finance })} finalLabel="ส่งรายการรับเงินเพื่อตรวจยืนยัน" />;
}

/** The transfer-day summary counts earlier unpaid money but this amount does not, so staff hear about it before the customer gets two totals. */
function EarlierUnpaidNotice({ sale, agreement, canMergeDown }: TaskData) {
  const earlier = earlierUnpaid(agreement?.instalments ?? []);
  if (earlier.total === BigInt(0)) return null;
  const canMerge = canMergeDown && earlier.down > BigInt(0);
  return <Notice className="mb-4 grid justify-items-start gap-2 tabular-nums">
    <p><strong>ยังมีงวดก่อนหน้าค้าง {formatMoney(earlier.total.toString())} บาท ไม่รวมในยอดด้านล่าง</strong></p>
    <p>{earlier.parts.map(part => `${part.label} ${formatMoney(part.amount.toString())} บาท`).join(" และ ")}</p>
    <p>ใบสรุปยอดวันโอนรวมเงินก้อนนี้ไว้แล้ว ยอดสองใบจึงไม่เท่ากัน{canMerge && " ถ้าจะให้ลูกค้าจ่ายดาวน์ที่ค้างในวันโอน ให้กดลูกค้าพร้อมโอนก่อน หลังออกใบหรือรับเงินวันโอนแล้วจะรวมไม่ได้"}</p>
    <p className="flex flex-wrap gap-3">{canMerge && <Link className={buttonVariants({ variant: "outline", size: "auto" })} href={taskHref(sale.id, "merge-down-payments")} prefetch={false}>ลูกค้าพร้อมโอน</Link>}
      <Link className={buttonVariants({ variant: "outline", size: "auto" })} href={`/sales/${sale.id}?tab=money#schedule`} prefetch={false}>ไปเก็บงวดที่ค้าง</Link></p>
  </Notice>;
}

export function ReceiveTransferDayTask(data: TaskData) {
  const { sale, finance, agreement } = data;
  const day = transferDay(agreement?.instalments ?? []);
  if (!day.rows.length) return null;
  return <><EarlierUnpaidNotice {...data} /><PaymentPaper brand={sale.brand} mode="receipt" issuer={finance?.issuer} plot={finance?.plot} action={preparePayment.bind(null, idOf(sale, sale.id, finance?.version))} caseId={sale.id}
    customerPhone={sale.customer_snapshot?.phone} salesperson={sale.customer_snapshot?.salesperson}
    customerName={sale.customer_name} customerAddress={sale.customer_snapshot?.address} label={transferDayLabel} amountCents={day.outstanding} amountEditable
    transferRows={day.rows} hiddenFields={{ kind: "instalment", invoice_id: "", is_transfer: "true" }}
    isReceiveNow={receivesNow({ sale, finance })} finalLabel="ส่งรายการรับเงินเพื่อตรวจยืนยัน" /></>;
}

export function IssueTransferInvoiceTask(data: TaskData) {
  const { sale, finance, agreement } = data;
  const day = transferDay(agreement?.instalments ?? []);
  if (!day.rows.length) return null;
  return <><EarlierUnpaidNotice {...data} /><PaymentPaper brand={sale.brand} mode="invoice" issuer={finance?.issuer} plot={finance?.plot} action={issuePointInvoice.bind(null, "transfer", idOf(sale))} caseId={sale.id}
    customerPhone={sale.customer_snapshot?.phone} salesperson={sale.customer_snapshot?.salesperson}
    customerName={sale.customer_name} customerAddress={sale.customer_snapshot?.address} label={`ยอดชำระวันโอน ${day.rows.length} รายการ`} grossCents={day.gross} creditCents={day.credit}
    receivedCents={day.received} amountCents={day.outstanding} lines={day.rows.map(row => ({ label: row.label, amount_cents: row.gross }))} finalLabel="ยืนยันออกใบแจ้งชำระ" /></>;
}

const sumRow = "flex justify-between gap-4 py-2";
export function MergeDownPaymentsTask({ sale, agreement }: TaskData) {
  const plan = downPlan(agreement?.instalments ?? [], todayInBangkok());
  const balance = balanceOf(agreement);
  if (!plan || !balance) return null;
  return <ActionForm action={changeDownPlan.bind(null, "merge", idOf(sale))} label="รวมเข้ายอดวันโอน">
    <p>รวมดาวน์ที่ยังไม่ชำระเข้ายอดวันโอน ลูกค้าจ่ายครั้งเดียวในวันโอน</p>
    <dl className="max-w-xl tabular-nums">
      <div className={sumRow}><dt>ยอดคงเหลือตอนนี้</dt><dd>{formatMoney(balance.net_cents)}</dd></div>
      <div className={sumRow}><dt>ดาวน์ที่ยังไม่ชำระ {plan.unpaidCount} งวด</dt><dd>+ {formatMoney(plan.outstanding.toString())}</dd></div>
      <div className={`${sumRow} border-t text-lg font-bold`}><dt>ยอดคงเหลือใหม่</dt><dd>{formatMoney((BigInt(balance.net_cents) + plan.outstanding).toString())}</dd></div>
    </dl>
    <p className="text-sm text-muted-foreground">ราคาบ้าน เงินที่รับแล้ว และใบเสร็จไม่เปลี่ยน ใบแจ้งชำระดาวน์ที่ยังไม่มีเงินเข้าจะถูกยกเลิก กลับมาผ่อนต่อได้จนกว่าจะออกใบแจ้งชำระวันโอน</p>
  </ActionForm>;
}

export function RestoreDownPaymentsTask({ sale, agreement }: TaskData) {
  const plan = downPlan(agreement?.instalments ?? [], todayInBangkok());
  if (!plan) return null;
  return <ActionForm action={changeDownPlan.bind(null, "restore", idOf(sale))} label="กลับไปผ่อนดาวน์ต่อ">
    <p>ยอด {formatMoney(plan.merged.toString())} บาทจะย้ายจากยอดคงเหลือกลับไปเป็นงวดดาวน์ตามแผนเดิม ราคาบ้านและเงินที่รับแล้วไม่เปลี่ยน</p>
  </ActionForm>;
}

export function TransferAmountTask({ sale, agreement, settlement }: TaskData) {
  const id = useId();
  const difference = settlement?.freebies_difference_cents;
  return <ActionForm action={setTransferAmount.bind(null, idOf(sale))} label="บันทึกยอดวันโอน">
    <p>ค่าบ้านที่ยังไม่ชำระตอนนี้ {formatMoney(houseOutstanding(agreement?.instalments ?? []).toString())} บาท (รวมงวดดาวน์ที่ค้าง) ระบบจะออกใบสรุปยอดวันโอน บันทึกใหม่ได้จนกว่าจะออกใบแจ้งชำระ</p>
    <div className="grid grid-cols-2 gap-4 max-[640px]:grid-cols-1">
      <Field><FieldLabel htmlFor={`${id}-fee`}>ค่าโอนกรรมสิทธิ์ (บาท)</FieldLabel><Input id={`${id}-fee`} name="transfer_fee" inputMode="decimal" defaultValue={amount(settlement?.transfer_fee_cents)} /></Field>
      <Field><FieldLabel htmlFor={`${id}-meter`}>ค่ามิเตอร์น้ำและไฟฟ้า (บาท)</FieldLabel><Input id={`${id}-meter`} name="meter" inputMode="decimal" defaultValue={amount(settlement?.meter_cents)} /></Field>
      <Field><FieldLabel htmlFor={`${id}-mortgage`}>ค่าจดจำนอง (บาท)</FieldLabel><Input id={`${id}-mortgage`} name="mortgage_fee" inputMode="decimal" defaultValue={amount(settlement?.mortgage_fee_cents)} />
        <FieldDescription>เฉพาะลูกค้าที่กู้ธนาคาร ไม่มีให้เว้นว่าง</FieldDescription></Field>
      <Field><FieldLabel htmlFor={`${id}-appraisal`}>ค่าประเมิน (บาท)</FieldLabel><Input id={`${id}-appraisal`} name="appraisal" inputMode="decimal" defaultValue={amount(settlement?.appraisal_cents)} />
        <FieldDescription>ไม่มีให้เว้นว่าง</FieldDescription></Field>
      <OverLoanTaxFields overLoanCents={settlement?.over_loan_cents ?? "0"} taxCents={settlement?.over_loan_tax_cents ?? "0"} />
      <Field><FieldLabel htmlFor={`${id}-sign`}>ส่วนต่างของแถม</FieldLabel><NativeSelect id={`${id}-sign`} name="difference_sign" defaultValue={difference?.startsWith("-") ? "deduct" : "add"}>
        <option value="add">ลูกค้าจ่ายเพิ่ม</option><option value="deduct">หักให้ลูกค้า</option></NativeSelect></Field>
      <Field><FieldLabel htmlFor={`${id}-difference`}>ยอดส่วนต่างของแถม (บาท)</FieldLabel><Input id={`${id}-difference`} name="difference" inputMode="decimal" defaultValue={amount(difference?.replace("-", ""))} />
        <FieldDescription>ไม่มีส่วนต่างให้เว้นว่าง ยอดนี้เปลี่ยนราคาบ้าน</FieldDescription></Field>
    </div>
    <Field><FieldLabel htmlFor={`${id}-note`}>หมายเหตุ</FieldLabel><Textarea id={`${id}-note`} name="note" maxLength={1000} defaultValue={settlement?.note} /></Field>
  </ActionForm>;
}
