"use client";

import { useActionState } from "react";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";
import { primaryActionClass, secondaryActionClass } from "@/components/action-link-styles";
import { formErrorClass } from "@/components/form-feedback";
import { Panel } from "@/components/panel";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { taravilleDefaultContractText } from "./taraville-default-text";

type Issuer = { legal_name: string; address: string; tax_id: string; contact: string; signer_name: string; contract_text: string };

/**
 * The company fields are resent unchanged; test mode is kept by the database (ADR 0066).
 */
export function ContractEditorForm({ action, issuer, brandName, cancelHref }: {
  action: (state: ActionState, data: FormData) => Promise<ActionState>;
  issuer?: Issuer; brandName: string; cancelHref: string;
}) {
  const isDefault = !issuer?.contract_text.trim();
  const [state, submit, isPending] = useActionState((previous: ActionState, data: FormData) => action(previous, data), { error: "" });
  return <form action={submit} className="grid min-w-0 max-w-[900px] gap-6">
    <fieldset className="m-0 grid min-w-0 gap-6 border-0 p-0" disabled={isPending}>
      <Panel className="grid min-w-0 gap-4">
        <Field>
          <FieldLabel htmlFor="issuer-contract_text">ข้อความข้อ 4–13 ของสัญญาจะซื้อจะขาย</FieldLabel>
          <Textarea id="issuer-contract_text" aria-describedby="issuer-contract_text-hint" name="contract_text" className="min-h-[360px]"
            maxLength={100000} required defaultValue={isDefault ? taravilleDefaultContractText : issuer?.contract_text} />
          <FieldDescription id="issuer-contract_text-hint">พิมพ์ต่อจากข้อ 3.7 ในสัญญาจะซื้อจะขายของ{brandName}ทุกฉบับ ขึ้นบรรทัดใหม่ต่อข้อ
            {isDefault && " · ข้อความตั้งต้นมาจากแบบฟอร์มบริษัท กรุณาเติมจำนวนงวดในข้อ 5 ก่อนบันทึก"}</FieldDescription>
        </Field>
        {(["legal_name", "address", "tax_id", "contact", "signer_name"] as const).map(key => <input key={key} type="hidden" name={key} value={issuer?.[key] ?? ""} />)}
      </Panel>
    </fieldset>
    {state.error && <p className={formErrorClass} role="alert">{state.error}</p>}
    <div className="flex flex-wrap items-center gap-3 max-[640px]:flex-col max-[640px]:items-stretch">
      <button type="submit" className={primaryActionClass} disabled={isPending}>{isPending ? "กำลังดำเนินการ…" : "บันทึกข้อความสัญญา"}</button>
      <a className={secondaryActionClass} href={cancelHref}>ยกเลิก</a>
    </div>
  </form>;
}
