"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ActionForm, type ActionState } from "@/app/(backoffice)/walkin/action-form";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { Quotation } from "@/lib/sales/contract-draft";
import type { SalesCase } from "@/lib/sales/models";
import { houseFields, quotationInput, quotationProblems, startQuotation } from "@/lib/sales/quotation-draft";
import { taskHref } from "@/lib/sales/tasks";
import { Tick, useSure } from "./sure-tick";

/** A new edition of an accepted quotation with another price or house, then its acceptance (`accept`), without leaving the contract. */
export function RequoteForm({ sale, from, accept, action }: { sale: SalesCase; from: Quotation; accept?: ReactNode; action: (state: ActionState, data: FormData) => Promise<ActionState> }) {
  const [isRedoing, setIsRedoing] = useState(false);
  const [draft, setDraft] = useState(() => ({ ...startQuotation(sale, { spec_rows: [], ...from.payload }, undefined, from.customer_snapshot), isUnpriced: false }));
  const value = JSON.stringify(quotationInput(draft)), sure = useSure(value);
  if (accept && !isRedoing) return <>{accept}<Button type="button" variant="outline" size="auto" className="justify-self-start self-start" onClick={() => setIsRedoing(true)}>แก้ราคาหรือแบบบ้านอีกครั้ง</Button></>;
  const save = async (state: ActionState, data: FormData): Promise<ActionState> => {
    const problem = quotationProblems(draft)[0];
    return problem ? { error: problem.why, field: problem.id.replace("quote-", "") } : action(state, data);
  };
  return <ActionForm action={save} label="ออกใบเสนอราคาฉบับใหม่">
    <input type="hidden" name="quotation_input" value={value} />
    <div className="grid gap-4">
      <Field><FieldLabel htmlFor="requote-price">ราคาก่อสร้าง (บาท)</FieldLabel><Input id="requote-price" name="price" inputMode="decimal" maxLength={20} required value={draft.price} onChange={event => setDraft({ ...draft, price: event.target.value.replaceAll(",", "") })} /></Field>
      <div className="grid grid-cols-2 gap-4 max-[640px]:grid-cols-1">{houseFields.map(({ key, label }) => <Field key={key} className={key === "model" ? "col-span-full" : undefined}><FieldLabel htmlFor={`requote-${key}`}>{label}</FieldLabel>
        <Input id={`requote-${key}`} name={key} required inputMode={key === "model" ? undefined : key === "usable_area" ? "decimal" : "numeric"} maxLength={key === "model" ? 200 : key === "usable_area" ? 13 : 3}
          value={draft.house[key]} onChange={event => setDraft({ ...draft, house: { ...draft.house, [key]: event.target.value } })} /></Field>)}</div>
      <p className="m-0 text-sm text-muted-foreground">ถ้าจะแก้วัสดุ เงื่อนไข หรือข้อมูลอื่น ให้ทำที่หน้าใบเสนอราคา</p>
      <Link className={buttonVariants({ variant: "outline", size: "auto", className: "justify-self-start" })} href={taskHref(sale.id, "issue-quotation")} prefetch={false}>ไปหน้าใบเสนอราคา</Link>
      <Tick {...sure.tick} required>ตรวจราคาและแบบบ้านแล้ว ออกเลขใบเสนอราคาฉบับใหม่ได้</Tick>
    </div>
  </ActionForm>;
}
