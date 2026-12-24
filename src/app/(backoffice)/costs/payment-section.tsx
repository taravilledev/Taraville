import type { ReactNode } from "react";
import { Status } from "@/components/status";

/** One titled part of a payment or a purchase bill, divided by a line. The record form and both details share it, so they read the same. */
export function Section({ title, children }: { title: ReactNode; children: ReactNode }) {
  return <section className="-mx-5 grid gap-3 border-b px-5 pb-5 last:border-b-0"><h3 className="m-0 text-md font-semibold">{title}</h3>{children}</section>;
}

type Fact = [name: string, value: ReactNode];
/** Name and value pairs; one without a value is left out. */
export function Facts({ facts, isMoney }: { facts: Fact[]; isMoney?: boolean }) {
  return <dl className={`m-0 grid gap-x-3 gap-y-2 text-sm [&_dd]:m-0 [&_dd]:font-medium [&_dd]:[overflow-wrap:anywhere] ${isMoney ? "[&_dd]:tabular-nums [&>div]:flex [&>div]:justify-between [&>div]:gap-3" : "grid-cols-2 [&_dt]:text-xs [&_dt]:text-foreground/75"}`}>
    {facts.filter(([, value]) => value).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
  </dl>;
}

/** Takes the place of "บันทึกผิด" once the record is cancelled: when, by whom, why, and what it changed. */
export function CancelledFacts({ at, by, reason, children }: { at: string; by: string | null; reason: string | null; children: ReactNode }) {
  return <Section title={<span className="flex flex-wrap items-center justify-between gap-2">บันทึกผิด<Status tone="inactive">ยกเลิกแล้ว</Status></span>}>
    <Facts facts={[["ยกเลิกเมื่อ", at], ["โดย", by ?? "-"], ["เหตุผล", reason]]} />{children}</Section>;
}
