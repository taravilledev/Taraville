import type { ReactNode } from "react";

/** Marks a number as team-wide when a Sale sees counts wider than their own rows (ADR 0015). */
export function TeamTag() {
  return <span className="rounded-full bg-secondary px-2 py-px text-xs font-semibold text-muted-foreground">ทั้งทีม</span>;
}

export function ReportBox({ title, isTeam, children }: { title: string; isTeam?: boolean; children: ReactNode }) {
  return <div className="flex min-w-0 flex-col gap-2">
    <h2 className="m-0 flex items-center gap-2 text-sm font-bold text-muted-foreground">{title}{isTeam && <TeamTag />}</h2>
    {children}
  </div>;
}

/** A count and its share of the month; the bar repeats the number, so it is hidden from readers. */
export function CountRow({ label, count, total, fill = "bg-primary" }: { label: string; count: number; total: number; fill?: string }) {
  return <li className="grid gap-1 text-sm">
    <span className="flex items-center justify-between gap-3"><span className="min-w-0 [overflow-wrap:anywhere]">{label}</span><b className="tabular-nums">{count.toLocaleString("th-TH")}</b></span>
    <span aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-secondary"><span className={`block h-full rounded-full ${fill}`} style={{ width: `${total ? Math.min(100, count / total * 100) : 0}%` }} /></span>
  </li>;
}
