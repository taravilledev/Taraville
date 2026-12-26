import type { ReactNode } from "react";
import Link from "next/link";
import { ChipLink, chipRowClass } from "@/components/chip-links";
import { tabLinksClass } from "@/components/tab-links";
import { cn } from "@/lib/utils";
import { signedMoney } from "@/lib/stock/bill-labels";
import { COST_GROUPS, costGroupFill, costGroupLabel, costHref, sharePercent, shownPart, sumCents, type CostFilters, type CostGroup } from "@/lib/stock/cost-view";
import type { CostList } from "@/lib/stock/costs";

const cardClass =
  "flex min-w-0 flex-col gap-1 rounded-lg border bg-card px-3.5 py-2.5 text-foreground no-underline hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary " +
  "aria-[current=page]:border-primary aria-[current=page]:bg-primary-tint";

/** The title, the buttons of the page and the two pages of ค่าใช้จ่าย. */
export function CostPageHeader({ title, current, children }: { title: string; current: "/costs" | "/costs/projects"; children: ReactNode }) {
  return <>
    {/* Not pageHeaderClass: it greys every <p> inside it, and the record drawer with its red error text sits in here. */}
    <div className="flex flex-wrap items-start justify-between gap-4 [&_h1]:m-0 [&_h1]:text-title">
      <div className="grid gap-1"><h1>{title}</h1><p className="m-0 text-sm text-muted-foreground">ยอดรวม VAT หลังหัก ณ ที่จ่าย</p></div>
      <div className="flex flex-wrap gap-2 max-md:w-full max-md:[&>*]:flex-1 max-md:[&>button]:order-first max-md:[&>button]:basis-full">{children}</div>
    </div>
    <nav aria-label="หน้าค่าใช้จ่าย" className={cn(tabLinksClass, "mt-3")}>
      {([["/costs", "ทุกรายการ"], ["/costs/projects", "สรุปแยกไซต์"]] as const).map(([href, label]) =>
        <Link key={href} href={href} prefetch={false} aria-current={current === href ? "page" : undefined}>{label}</Link>)}
    </nav>
  </>;
}

/** ทั้งหมด first and open by default (owner, 2026-12-23). The sums follow the Project, company, type and period, and the waiting-only view, not the search. */
export function CostTabs({ filters, list }: { filters: CostFilters; list: CostList }) {
  const parts = COST_GROUPS.map(group => ({ group, ...shownPart(list.groups[group], filters.status) }));
  const total = sumCents(parts.map(part => part.cents));
  const tabs: { group?: CostGroup; label: string; cents: string; count: number; fill: string }[] = [
    { label: "ทั้งหมด", cents: total, count: parts.reduce((sum, part) => sum + part.count, 0), fill: "bg-muted-foreground" },
    ...parts.map(part => ({ ...part, label: costGroupLabel[part.group], fill: costGroupFill[part.group] })),
  ];
  return <nav aria-label="กลุ่มค่าใช้จ่าย" className="mt-3 grid grid-cols-2 gap-2.5 md:grid-cols-4">
    {tabs.map(tab => <Link key={tab.label} prefetch={false} scroll={false} className={cardClass} aria-current={tab.group === filters.group ? "page" : undefined}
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

/** Inside a group, its sub-types, each with its sum, to narrow the list. */
export function GroupKey({ filters, list }: { filters: CostFilters; list: CostList }) {
  if (!filters.group) return null;
  const link = (category: string | undefined) => costHref(filters, { category, payee: undefined, show: 0 });
  return <ul className={cn(chipRowClass, "m-0 mt-3 list-none p-0")} aria-label={`ประเภทย่อยของ${costGroupLabel[filters.group]}`}>
    <li><ChipLink href={link(undefined)} isCurrent={!filters.category}>ทุกประเภทย่อย</ChipLink></li>
    {list.sub_types.map(item => ({ ...item, ...shownPart(item, filters.status) })).filter(item => item.count > 0).map(item => <li key={item.expense_category_id}>
      <ChipLink href={link(item.expense_category_id)} isCurrent={filters.category === item.expense_category_id}>
        {item.label}<span className="text-xs tabular-nums">{signedMoney(item.cents)}</span></ChipLink></li>)}
  </ul>;
}
