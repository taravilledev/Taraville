import { ActionForm } from "@/app/(backoffice)/walkin/action-form";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { addressPartKeys, addressPartLabels } from "@/lib/sales/models";
import { saveIssuer } from "../../money-actions";
import type { Brand, Issuer } from "./issuer-data";
import { PreservedFlags } from "./preserved-fields";

/** The company that issues the papers. It re-posts the contract text and approval untouched. */
export function CompanyForm({ brand, issuer, requestId, caseId }: { brand: Brand; issuer?: Issuer; requestId: string; caseId?: string }) {
  return <ActionForm action={saveIssuer.bind(null, { brand, version: issuer?.version ?? 0, requestId, caseId })} label="บันทึกข้อมูลบริษัท">
    <div className="grid gap-4">
      <Field><FieldLabel htmlFor="issuer-legal_name">ชื่อนิติบุคคล / ผู้ออกเอกสาร</FieldLabel><Input id="issuer-legal_name" name="legal_name" maxLength={300} required defaultValue={issuer?.legal_name} /></Field>
      <Field><FieldLabel htmlFor="issuer-tax_id">เลขประจำตัวผู้เสียภาษี</FieldLabel><Input id="issuer-tax_id" name="tax_id" maxLength={40} defaultValue={issuer?.tax_id} /></Field>
      <Field><FieldLabel htmlFor="issuer-address">ที่อยู่</FieldLabel><Textarea id="issuer-address" className="min-h-[100px]" name="address" required maxLength={3000} defaultValue={issuer?.address} /></Field>
      <Field><FieldLabel htmlFor="issuer-contact">ข้อมูลติดต่อ</FieldLabel><Input id="issuer-contact" name="contact" maxLength={500} defaultValue={issuer?.contact} /></Field>
      <Field><FieldLabel htmlFor="issuer-signer_name">ผู้มีอำนาจลงนาม (พิมพ์ในสัญญาจอง)</FieldLabel><Input id="issuer-signer_name" name="signer_name" maxLength={200} defaultValue={issuer?.signer_name} /></Field>
      {brand === "TARAVILLE" && <fieldset className="m-0 grid min-w-0 grid-cols-2 gap-4 border-0 p-0">
        <legend className="mb-2 p-0 font-medium">ที่อยู่ในสัญญาจะซื้อจะขาย</legend>
        <FieldDescription className="col-span-full">แยกช่องตามแบบฟอร์มสัญญา ถ้าเว้นว่างทั้งหมด สัญญาจะพิมพ์ที่อยู่ช่องบนแทน</FieldDescription>
        {addressPartKeys.map(key => <Field key={key}><FieldLabel htmlFor={`issuer-address_${key}`}>{addressPartLabels[key]}</FieldLabel>
          <Input id={`issuer-address_${key}`} name={`address_${key}`} maxLength={200} defaultValue={issuer?.address_parts?.[key]} /></Field>)}
      </fieldset>}
      <textarea hidden readOnly name="contract_text" defaultValue={issuer?.contract_text ?? ""} />
      <PreservedFlags issuer={issuer} keepApproval={brand === "BAAN_KUNAPAP"} />
    </div>
  </ActionForm>;
}
