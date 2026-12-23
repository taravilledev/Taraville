"use client";

import { useContext, useId, useState } from "react";
import { ActionForm, type ActionState } from "@/app/(backoffice)/walkin/action-form";
import { Field, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { firstClauseNumber, joinClauses, splitClauses } from "@/lib/sales/contract-clauses";
import type { Issuer } from "../../settings/issuers/issuer-data";
import { PanelItem } from "./edit-panel";

/** One clause of the company's standard text; the other clauses and the company are posted back as they were. */
export function ClauseForm({ action, issuer }: { action: (state: ActionState, data: FormData) => Promise<ActionState>; issuer: Issuer }) {
  const id = useId();
  const index = useContext(PanelItem);
  const clauses = splitClauses(issuer.contract_text);
  const [text, setText] = useState(clauses[index] ?? "");
  return <ActionForm action={action} label="บันทึกข้อความสัญญา">
    <Field><FieldLabel htmlFor={`${id}-clause`}>ข้อ {firstClauseNumber + index}</FieldLabel>
      <Textarea id={`${id}-clause`} name="clause" className="min-h-[220px]" required maxLength={10000} value={text} onChange={event => setText(event.target.value)} /></Field>
    <input type="hidden" name="contract_text" value={joinClauses(clauses.map((clause, position) => position === index ? text : clause))} />
    {(["legal_name", "address", "tax_id", "contact", "signer_name"] as const).map(key => <input key={key} type="hidden" name={key} value={issuer[key]} />)}
  </ActionForm>;
}
