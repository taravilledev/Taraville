"use client";

import { useActionState, useState } from "react";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";
import { primaryActionClass, secondaryActionClass } from "@/components/action-link-styles";
import { formErrorClass } from "@/components/form-feedback";
import { Panel } from "@/components/panel";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { firstClauseNumber, joinClauses, missedCountGap, splitClauses } from "@/lib/sales/contract-clauses";
import { ContractClauses } from "../../../[id]/tasks/contract-party-fields";
import { taravilleDefaultClauses } from "./taraville-default-text";
import styles from "./contract-editor.module.css";

type Issuer = { legal_name: string; address: string; tax_id: string; contact: string; signer_name: string; contract_text: string };

/**
 * Clauses 4–13 of the Taraville sale contract, one box per clause (ADR 0089 decision 3); the paper numbers them from 4.
 * The company fields are resent unchanged; test mode is kept by the database (ADR 0066).
 */
export function ContractEditorForm({ action, issuer, brandName, cancelHref }: {
  action: (state: ActionState, data: FormData) => Promise<ActionState>;
  issuer?: Issuer; brandName: string; cancelHref: string;
}) {
  const saved = splitClauses(issuer?.contract_text ?? "");
  const isDefault = saved.length === 0;
  const [clauses, setClauses] = useState(isDefault ? taravilleDefaultClauses : saved);
  const text = joinClauses(clauses);
  const [state, submit, isPending] = useActionState((previous: ActionState, data: FormData) => action(previous, data), { error: "" });
  return <form action={submit} className="grid min-w-0 max-w-[900px] gap-6">
    <fieldset className="m-0 grid min-w-0 gap-6 border-0 p-0" disabled={isPending}>
      <Panel className="grid min-w-0 gap-4">
        <Field>
          <FieldLabel>ข้อสัญญาจะซื้อจะขาย ต่อจากข้อ 3</FieldLabel>
          <FieldDescription>พิมพ์ต่อจากข้อ 3.7 ในสัญญาจะซื้อจะขายของ{brandName}ทุกฉบับ ไม่ต้องพิมพ์เลขข้อ ระบบใส่ให้ตามลำดับ
            {missedCountGap(clauses) && " · จุดไข่ปลาหน้าคำว่า “งวด” เป็นช่องให้กรอกจำนวนในสัญญาแต่ละฉบับ ถ้าทุกฉบับใช้เลขเดียวกันให้พิมพ์เลขแทน"}
            {isDefault && " · ข้อความตั้งต้นมาจากแบบฟอร์มบริษัท"}</FieldDescription>
          <div className={styles.clauses}><ContractClauses clauses={clauses} onChange={setClauses} label="ข้อ" start={firstClauseNumber} /></div>
        </Field>
        <input type="hidden" name="contract_text" value={text} />
        {(["legal_name", "address", "tax_id", "contact", "signer_name"] as const).map(key => <input key={key} type="hidden" name={key} value={issuer?.[key] ?? ""} />)}
      </Panel>
    </fieldset>
    {state.error && <p className={formErrorClass} role="alert">{state.error}</p>}
    <div className="flex flex-wrap items-center gap-3 max-[640px]:flex-col max-[640px]:items-stretch">
      <button type="submit" className={primaryActionClass} disabled={isPending || !text}>{isPending ? "กำลังดำเนินการ…" : "บันทึกข้อความสัญญา"}</button>
      <a className={secondaryActionClass} href={cancelHref}>ยกเลิก</a>
    </div>
  </form>;
}
