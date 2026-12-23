import Link from "next/link";
import { cn } from "@/lib/utils";
import { signedMoney } from "@/lib/stock/bill-labels";
import { COST_GROUPS, costGroupFill, costGroupLabel, costHref, sharePercent, shownPart, sumCents, type CostFilters, type CostGroup } from "@/lib/stock/cost-view";
import type { CostList } from "@/lib/stock/costs";

const tabClass =
  "flex min-w-0 flex-col gap-1 rounded-md border border-t-3 border-line-strong bg-muted px-3 pt-2 pb-3 text-foreground no-underline hover:bg-card md:px-4 " +
  // From 768px the row sits on the panel below like folder tabs; the open one loses its bottom line.
  "md:-mb-px md:rounded-b-none aria-[current=page]:border-t-primary aria-[current=page]:bg-card aria-[current=page]:md:border-b-card";

/** ทั้งหมด first and open by default (owner, 2026-12-23). The sums follow the Project, company, type and period, and the waiting-only view, not the search. */
export function CostTabs({ filters, list }: { filters: CostFilters; list: CostList }) {
  const parts = COST_GROUPS.map(group => ({ group, ...shownPart(list.groups[group], filters.status) }));
  const total = sumCents(parts.map(part => part.cents));
  const tabs: { group?: CostGroup; label: string; cents: string; count: number; fill: string }[] = [
    { label: "ทั้งหมด", cents: total, count: parts.reduce((sum, part) => sum + part.count, 0), fill: "bg-muted-foreground" },
    ...parts.map(part => ({ ...part, label: costGroupLabel[part.group], fill: costGroupFill[part.group] })),
  ];
  return <nav aria-label="กลุ่มค่าใช้จ่าย" className="grid grid-cols-2 gap-2 max-md:mb-3 md:grid-cols-4 md:gap-1.5">
    {tabs.map(tab => <Link key={tab.label} prefetch={false} scroll={false} className={tabClass} aria-current={tab.group === filters.group ? "page" : undefined}
      href={costHref(filters, { group: tab.group, category: undefined, payee: undefined, show: 0 })}>
      <span className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm"><span className="font-semibold">{tab.label}</span>
        <span className="text-xs text-foreground/75">{tab.count.toLocaleString("th-TH")} รายการ</span></span>
      <span className="text-lg/[1.4] font-semibold tabular-nums [overflow-wrap:anywhere]">{signedMoney(tab.cents)}</span>
      <span aria-hidden="true" className="mt-1 h-1.5 overflow-hidden rounded-full bg-border">
        <span className={cn("block h-full rounded-full", tab.fill)} style={{ width: `${sharePercent(tab.cents, total)}%` }} /></span>
    </Link>)}
  </nav>;
}

/** Sits on the first text line; `className="mt-0"` where the row is centred. */
export function GroupMark({ group, className }: { group: CostGroup; className?: string }) {
  return <span aria-hidden="true" className={cn("mt-[0.4em] size-2.5 shrink-0 rounded-[2px]", costGroupFill[group], className)} />;
}

/** On ทั้งหมด the colour key; inside a group its sub-types, each with its sum, to narrow the list. */
export function GroupKey({ filters, list }: { filters: CostFilters; list: CostList }) {
  if (!filters.group) return <ul className="m-0 flex list-none flex-wrap gap-x-5 gap-y-1 p-0 text-sm" aria-label="สีของแต่ละกลุ่ม">
    {COST_GROUPS.map(group => <li key={group} className="flex gap-2"><GroupMark group={group} />{costGroupLabel[group]}</li>)}
  </ul>;
  const chip = "inline-flex min-h-(--tap-min) items-center gap-2 rounded-full border border-line-strong bg-card px-3 text-sm text-foreground no-underline hover:bg-muted " +
    "aria-[current=true]:border-primary aria-[current=true]:bg-primary aria-[current=true]:text-primary-foreground";
  const link = (category: string | undefined) => costHref(filters, { category, payee: undefined, show: 0 });
  return <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label={`ประเภทย่อยของ${costGroupLabel[filters.group]}`}>
    <li><Link className={chip} prefetch={false} scroll={false} href={link(undefined)} aria-current={!filters.category || undefined}>ทุกประเภทย่อย</Link></li>
    {list.sub_types.map(item => ({ ...item, ...shownPart(item, filters.status) })).filter(item => item.count > 0).map(item => <li key={item.expense_category_id}>
      <Link className={chip} prefetch={false} scroll={false} href={link(item.expense_category_id)} aria-current={filters.category === item.expense_category_id || undefined}>
        {item.label}<span className="text-xs tabular-nums">{signedMoney(item.cents)}</span></Link></li>)}
  </ul>;
}
