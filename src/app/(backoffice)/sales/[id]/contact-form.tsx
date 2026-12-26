import { useId } from "react";
import { ActionForm } from "@/app/(backoffice)/walkin/action-form";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { SalesCase } from "@/lib/sales/models";
import { saveContact } from "../actions";
import { AddressFields } from "./address-fields";

/** The customer's phone and address after signing (ADR 0096 decision 9). Quality House prints only the one-line address, so its parts are not asked for. */
export function ContactForm({ sale, requestId, formId }: { sale: SalesCase; requestId: string; formId?: string }) {
  const id = useId(), kept = sale.customer_snapshot;
  return <ActionForm id={formId} action={saveContact.bind(null, { id: sale.id, version: sale.version, requestId })} label="บันทึกที่อยู่และเบอร์โทร">
    <div className="grid grid-cols-2 gap-4 max-[640px]:grid-cols-1">
      <Field className="col-span-full"><FieldLabel htmlFor={`${id}-phone`}>เบอร์โทรศัพท์</FieldLabel><Input id={`${id}-phone`} name="phone" type="tel" maxLength={80} defaultValue={kept?.phone} /></Field>
      <AddressFields id={id} parts={kept?.address_parts} address={kept?.address} only={sale.brand === "BAAN_KUNAPAP" ? ["address"] : undefined} />
      <Field className="col-span-full"><FieldLabel htmlFor={`${id}-reason`}>เหตุผลที่แก้</FieldLabel>
        <Textarea id={`${id}-reason`} name="reason" required maxLength={1000} aria-describedby={`${id}-reason-hint`} />
        <FieldDescription id={`${id}-reason-hint`}>เก็บไว้ในประวัติพร้อมค่าเดิม สัญญาและใบที่ออกแล้วพิมพ์เหมือนเดิม</FieldDescription></Field>
    </div>
  </ActionForm>;
}
