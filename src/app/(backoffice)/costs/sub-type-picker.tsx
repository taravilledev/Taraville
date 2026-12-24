"use client";

import { useId, useState, useTransition } from "react";
import { formErrorClass } from "@/components/form-feedback";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { Input } from "@/components/ui/input";
import { COST_GROUPS, costGroupLabel, type CostGroup } from "@/lib/stock/cost-view";
import type { PaymentChoices } from "@/lib/stock/costs";
import { addSubType } from "./actions";
import { GroupMark } from "./cost-tabs";

/** A native radio inside its label: the label is the button, the keyboard and the form behave as usual. */
export const choiceClass =
  "cursor-pointer border border-line-strong bg-card has-checked:border-primary has-checked:bg-primary-tint has-checked:font-semibold " +
  "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary";

export function GroupPicker({ group, onChange }: { group: CostGroup; onChange: (group: CostGroup) => void }) {
  const id = useId();
  return <div role="radiogroup" aria-label="กลุ่มค่าใช้จ่าย" className="grid grid-cols-3 gap-2">
    {COST_GROUPS.map(item => <label key={item} className={`${choiceClass} flex min-h-11 items-center justify-center gap-2 rounded-sm px-2`}>
      <input type="radio" className="sr-only" name={id} checked={item === group} onChange={() => onChange(item)} />
      <GroupMark group={item} className="mt-0" />{costGroupLabel[item]}</label>)}
  </div>;
}

/** One searchable field however many sub-types the group has. A missing one is added here without leaving the form. Give it the group as its `key`. */
export function SubTypeField({ id, subTypes, group, value, isInvalid, errorId, onChange }: {
  id: string; subTypes: PaymentChoices["sub_types"]; group: CostGroup; value: string; isInvalid: boolean; errorId: string; onChange: (categoryId: string) => void;
}) {
  const [added, setAdded] = useState<{ label: string; code: string } | null>(null); // the open "เพิ่มประเภทย่อย" row
  const [error, setError] = useState("");
  const [isPending, startTransition] = useTransition();
  const options = subTypes.filter(item => item.cost_group === group).map(item => ({ id: item.id, label: item.label, code: item.account_code ?? undefined }));

  function add() {
    if (!added) return;
    setError("");
    startTransition(async () => {
      const result = await addSubType({ label: added.label, code: added.code, group, requestId: crypto.randomUUID() });
      if ("error" in result) { setError(result.error); return; }
      setAdded(null);
      onChange(result.id);
    });
  }

  return <div className="grid gap-2">
    <div className="grid gap-1"><label htmlFor={id} className="font-medium">ประเภทย่อย</label>
      <Combobox id={id} options={options} value={value} onValueChange={onChange} placeholder="เลือกประเภทย่อย" searchPlaceholder="ค้นหาชื่อหรือรหัส" emptyText="ไม่พบประเภทย่อย"
        aria-invalid={isInvalid || undefined} aria-describedby={isInvalid ? errorId : undefined} createLabel="เพิ่มประเภทย่อย" onCreate={label => { setError(""); setAdded({ label, code: "" }); }} /></div>
    {added && <div className="grid gap-2 rounded-sm bg-muted p-3">
      <div className="grid grid-cols-[minmax(0,1fr)_8rem] gap-2 max-[480px]:grid-cols-1">
        <Input aria-label="ชื่อประเภทย่อย" placeholder={`ชื่อประเภทย่อยใน${costGroupLabel[group]}`} maxLength={100} value={added.label} disabled={isPending} autoFocus
          onChange={event => setAdded({ ...added, label: event.target.value })} />
        <Input aria-label="รหัสบัญชี" placeholder="รหัส (ถ้ามี)" maxLength={10} value={added.code} disabled={isPending} onChange={event => setAdded({ ...added, code: event.target.value })} />
      </div>
      {error && <p role="alert" className={`${formErrorClass} m-0 text-sm`}>{error}</p>}
      <div className="flex gap-2"><Button type="button" size="sm" disabled={isPending || !added.label.trim()} onClick={add}>{isPending ? "กำลังเพิ่ม…" : "เพิ่ม"}</Button>
        <Button type="button" size="sm" variant="ghost" disabled={isPending} onClick={() => { setAdded(null); setError(""); }}>ไม่เพิ่ม</Button></div>
    </div>}
  </div>;
}
