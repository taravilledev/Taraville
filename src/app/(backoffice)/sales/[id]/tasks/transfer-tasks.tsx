import { useId } from "react";
import { ActionForm } from "@/app/(backoffice)/walkin/action-form";
import { formatMoney } from "@/lib/sales/money";
import { addDownPayment, setTransferAmount } from "../../transfer-actions";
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

export function TransferAmountTask({ sale, agreement, settlement }: TaskData) {
  const id = useId();
  const balance = balanceOf(agreement);
  const difference = settlement?.freebies_difference_cents;
  return <ActionForm action={setTransferAmount.bind(null, idOf(sale))} label="บันทึกยอดวันโอน">
    <p>ยอดคงเหลือค่าบ้านตอนนี้ {formatMoney(balance?.net_cents ?? "0")} บาท ระบบจะออกใบสรุปยอดวันโอน บันทึกใหม่ได้จนกว่าจะออกใบแจ้งชำระ</p>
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
