import { useId } from "react";
import { ActionForm } from "@/app/(backoffice)/walkin/action-form";
import { formatMoney } from "@/lib/sales/money";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { saveBookingSummary } from "../../adjustment-actions";
import { summaryPayloadSchema } from "../../documents/[id]/booking-summary-paper";
import { ItemBoxes } from "./item-boxes";
import { PaymentMethodFields } from "./payment-method-fields";
import { idOf, type TaskData } from "./task-data";

const baht = (cents: string | null | undefined) => cents ? formatMoney(cents).replaceAll(",", "") : undefined;

/** Saving again makes a new summary, so the form starts from what the last one agreed. */
export function BookingSummaryTask({ sale, reservation }: Pick<TaskData, "sale" | "reservation">) {
  const id = useId();
  const last = summaryPayloadSchema.safeParse(reservation?.last_summary).data;
  return <ActionForm action={saveBookingSummary.bind(null, idOf(sale))} label="บันทึกสรุปการจอง">
    <p>สรุปจากข้อมูลการขายล่าสุด ยังไม่กันแปลงจนกว่าจะทำสัญญาจอง{sale.status === "reserved" ? " บันทึกใหม่แล้วต้องทำสัญญาจองใหม่" : ""}</p>
    {sale.net_price_cents != null && <p>ราคาสุทธิ {formatMoney(sale.net_price_cents)} บาท</p>}
    <div className="grid grid-cols-2 gap-4 max-[640px]:grid-cols-1">
      <Field><FieldLabel htmlFor={`${id}-booking`}>ยอดจอง (บาท)</FieldLabel><Input id={`${id}-booking`} name="booking" inputMode="decimal" required defaultValue={baht(last?.booking_cents)} /></Field>
      <Field><FieldLabel htmlFor={`${id}-contract`}>ยอดวันทำสัญญา (บาท)</FieldLabel><Input id={`${id}-contract`} name="contract" inputMode="decimal" defaultValue={baht(last?.contract_cents)} /></Field>
      <Field><FieldLabel htmlFor={`${id}-down`}>ยอดดาวน์รวม (บาท)</FieldLabel><Input id={`${id}-down`} name="down" inputMode="decimal" defaultValue={baht(last?.down_cents)} aria-describedby={`${id}-down-note`} />
        <FieldDescription id={`${id}-down-note`}>ไม่รวมยอดจองและยอดวันทำสัญญา</FieldDescription></Field>
      <Field><FieldLabel htmlFor={`${id}-down_count`}>ผ่อนดาวน์กี่งวด</FieldLabel><Input id={`${id}-down_count`} name="down_count" inputMode="numeric" pattern="[1-9][0-9]?" defaultValue={last?.down_count ?? undefined} /></Field>
      <PaymentMethodFields initialMethod={last?.payment_method ?? ""} initialMortgage={baht(last?.mortgage_cents)} />
      <Field><FieldLabel htmlFor={`${id}-booking_date`}>วันนัดจอง</FieldLabel><Input id={`${id}-booking_date`} name="booking_date" type="date" defaultValue={last?.booking_date ?? undefined} /></Field>
      <Field><FieldLabel htmlFor={`${id}-contract_date`}>วันนัดทำสัญญา</FieldLabel><Input id={`${id}-contract_date`} name="contract_date" type="date" defaultValue={last?.contract_date ?? undefined} /></Field>
      <Field><FieldLabel htmlFor={`${id}-down_date`}>วันนัดดาวน์งวดแรก</FieldLabel><Input id={`${id}-down_date`} name="down_date" type="date" defaultValue={last?.down_date ?? undefined} /></Field>
      <ItemBoxes name="conditions" label="เงื่อนไข" defaultValue={last?.conditions} />
      <ItemBoxes name="freebies" label="ของแถม" defaultValue={last?.freebies} />
    </div>
  </ActionForm>;
}
