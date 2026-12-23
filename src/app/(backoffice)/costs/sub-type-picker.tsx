"use client";

import { useId, useState, useTransition } from "react";
import Link from "next/link";
import { formErrorClass } from "@/components/form-feedback";
import { noticeClass } from "@/components/notice";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { COST_GROUPS, costGroupLabel, type CostGroup } from "@/lib/stock/cost-view";
import type { PaymentChoices } from "@/lib/stock/costs";
import { cn } from "@/lib/utils";
import { addSubType } from "./actions";
import { GroupMark } from "./cost-tabs";

const FIRST_SHOWN = 6;
/** A native radio inside its label: the label is the button, the keyboard and the form behave as usual. */
export const choiceClass =
  "cursor-pointer border border-line-strong bg-card has-checked:border-primary has-checked:bg-primary-tint has-checked:font-semibold " +
  "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary";

/** Group first, then the sub-type inside it. A sub-type that is missing is added here without leaving the form. */
export function SubTypePicker({ subTypes, group, value, onChange }: {
  subTypes: PaymentChoices["sub_types"]; group: CostGroup; value: string; onChange: (group: CostGroup, categoryId: string) => void;
}) {
  const id = useId();
  const [isAll, setIsAll] = useState(false);
  const [added, setAdded] = useState<{ label: string; code: string } | null>(null); // the open "เพิ่มประเภทย่อย" row
  const [error, setError] = useState("");
  const [isPending, startTransition] = useTransition();
  const inGroup = subTypes.filter(item => item.cost_group === group);
  const shown = isAll ? inGroup : inGroup.filter((item, index) => index < FIRST_SHOWN || item.id === value);

  function add() {
    if (!added) return;
    setError("");
    startTransition(async () => {
      const result = await addSubType({ label: added.label, code: added.code, group, requestId: crypto.randomUUID() });
      if ("error" in result) { setError(result.error); return; }
      setAdded(null);
      onChange(group, result.id);
    });
  }

  return <div className="grid gap-3">
    <div role="radiogroup" aria-label="กลุ่มค่าใช้จ่าย" className="grid grid-cols-3 gap-2">
      {COST_GROUPS.map(item => <label key={item} className={`${choiceClass} flex min-h-11 items-center justify-center gap-2 rounded-sm px-2`}>
        <input type="radio" className="sr-only" name={`${id}-group`} checked={item === group} onChange={() => { onChange(item, ""); setIsAll(false); setAdded(null); setError(""); }} />
        <GroupMark group={item} className="mt-0" />{costGroupLabel[item]}</label>)}
    </div>
    <div role="radiogroup" aria-label="ประเภทย่อย" className="flex flex-wrap gap-1.5">
      {shown.map(item => <label key={item.id} className={cn(choiceClass, "inline-flex min-h-9 items-center gap-2 rounded-full px-3 has-checked:bg-primary has-checked:text-primary-foreground")}>
        <input type="radio" className="sr-only" name={`${id}-type`} checked={item.id === value} onChange={() => onChange(group, item.id)} />
        {item.label}{item.account_code && <span className="text-xs">{item.account_code}</span>}</label>)}
      {inGroup.length > shown.length && <Button type="button" variant="secondary" size="sm" className="h-9 rounded-full" onClick={() => setIsAll(true)}>ดูทั้งหมด {inGroup.length} ประเภท</Button>}
      {!added && <Button type="button" variant="outline" size="sm" className="h-9 rounded-full border-dashed text-primary" onClick={() => setAdded({ label: "", code: "" })}>เพิ่มประเภทย่อย</Button>}
    </div>
    {added && <div className="grid gap-2 rounded-sm bg-muted p-3">
      <div className="grid grid-cols-[minmax(0,1fr)_8rem] gap-2 max-[480px]:grid-cols-1">
        <Input aria-label="ชื่อประเภทย่อย" placeholder={`ชื่อประเภทย่อยใน${costGroupLabel[group]}`} maxLength={100} value={added.label} disabled={isPending} autoFocus
          onChange={event => setAdded({ ...added, label: event.target.value })} />
        <Input aria-label="รหัสบัญชี" placeholder="รหัส (ถ้ามี)" maxLength={10} value={added.code} disabled={isPending} onChange={event => setAdded({ ...added, code: event.target.value })} />
      </div>
      {error && <p role="alert" className={`${formErrorClass} m-0 text-sm`}>{error}</p>}
      <div className="flex gap-2"><Button type="button" size="sm" disabled={isPending || !added.label.trim()} onClick={add}>{isPending ? "กำลังเพิ่ม…" : "เพิ่ม"}</Button>
        <Button type="button" size="sm" variant="ghost" disabled={isPending} onClick={() => { setAdded(null); setError(""); }}>ยกเลิก</Button></div>
    </div>}
    {group === "material" && <p className={`${noticeClass} m-0 text-sm`}>บิลร้านที่มีหลายรายการหรือมี VAT ให้<Link href="/stock/bills/new" prefetch={false}>คีย์เป็นบิลซื้อ</Link> ยอดจะมาขึ้นหน้านี้เอง ไม่ต้องบันทึกซ้ำ</p>}
  </div>;
}
