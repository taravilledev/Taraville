"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

type Props = { q: string; hidden: Record<string, string>; periods?: { options: { query: string; label: string }[]; current: string; from: string; to: string } };

/** Search, and for receipts the period. Every change goes to the address, so the server answers and the page can be shared. A new period is a step the Back button returns from; typing is not. */
export function BillControls({ q, hidden, periods }: Props) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [choice, setChoice] = useState(periods?.current ?? "");
  useEffect(() => () => clearTimeout(timer.current), []);

  function apply(chosen: string, go: "push" | "replace") {
    if (!form.current) return;
    const data = new FormData(form.current);
    const params = new URLSearchParams(chosen === "custom" ? { by: "custom" } : chosen);
    for (const [key, value] of data) if (key !== "period" && typeof value === "string" && value) params.set(key, value);
    router[go](`/reports/bills${params.size ? `?${params}` : ""}`, { scroll: false });
  }
  function onChange({ target }: ChangeEvent<HTMLFormElement>) {
    clearTimeout(timer.current);
    if (target.name === "period") setChoice(target.value);
    // The two dates wait for the button: a half-typed year is a date too.
    if (target.type === "date" || (target.name === "period" && target.value === "custom")) return;
    const chosen = target.name === "period" ? target.value : choice;
    if (target.name === "q") timer.current = setTimeout(() => apply(chosen, "replace"), 300);
    else apply(chosen, "push");
  }

  return <form ref={form} className="flex flex-1 flex-wrap items-center gap-2 max-md:basis-full" action="/reports/bills" onChange={onChange} onSubmit={event => { event.preventDefault(); clearTimeout(timer.current); apply(choice, choice === "custom" ? "push" : "replace"); }}>
    {Object.entries(hidden).map(([key, value]) => <input key={key} type="hidden" name={key} value={value} />)}
    <Input className="max-w-80 flex-[1_1_220px] max-md:max-w-none max-md:basis-full" type="search" name="q" aria-label="ค้นหาใบ" placeholder="เลขที่ใบ รหัสโครงการ หรือชื่อลูกค้า" defaultValue={q} maxLength={150} autoComplete="off" />
    {periods && <div className="ms-auto flex flex-wrap items-center gap-2 max-md:ms-0 max-md:w-full">
      {choice === "custom" && <div className="flex items-center gap-2 max-md:w-full">
        <Input type="date" name="from" aria-label="รับเงินตั้งแต่วันที่" defaultValue={periods.from} required /><span className="text-sm text-muted-foreground">ถึง</span>
        <Input type="date" name="to" aria-label="รับเงินถึงวันที่" defaultValue={periods.to} required /><Button type="submit" variant="outline">แสดง</Button></div>}
      <NativeSelect name="period" aria-label="ช่วงวันที่รับเงิน" wrapperClassName="min-w-56 max-md:w-full" value={choice} onChange={() => {}}>
        {periods.options.map(option => <option key={option.query} value={option.query}>{option.label}</option>)}
        <option value="custom">กำหนดเอง</option>
      </NativeSelect>
    </div>}
  </form>;
}
