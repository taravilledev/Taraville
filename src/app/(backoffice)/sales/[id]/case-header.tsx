import type { ReactNode } from "react";
import { caseStatusLabels, caseStatusTones, type SalesCase } from "@/lib/sales/models";
import { pageHeaderClass } from "@/components/page-header";
import { Status } from "@/components/status";
import { BackLink } from "@/components/back-link";
import { BrandMark } from "@/components/brand-tag";
import { HeaderMenu, type MenuItem } from "@/components/menu-popover";

const stepsClass = "m-0 flex list-none flex-wrap gap-2 p-0 [&_li]:rounded-full [&_li]:border [&_li]:px-4 [&_li]:py-1 [&_li]:text-sm [&_li]:text-muted-foreground " +
  "[&_li[data-done=true]]:bg-accent [&_li[data-done=true]]:text-foreground [&_li[aria-current=step]]:border-primary [&_li[aria-current=step]]:bg-primary [&_li[aria-current=step]]:font-bold [&_li[aria-current=step]]:text-primary-foreground";
const stages = {
  TARAVILLE: ["draft", "reserved", "contracted", "completed"],
  BAAN_KUNAPAP: ["draft", "contracted", "completed"],
} as const;

/** Whose project this is, its state, and the rare actions. `showProgress` is for readers without the stage bar. */
export function CaseHeader({ sale, house, menu = [], navigation, showProgress = true }: {
  sale: SalesCase; house: string | null; menu?: MenuItem[]; navigation?: ReactNode; showProgress?: boolean;
}) {
  const flow: readonly string[] = stages[sale.brand];
  const current = flow.indexOf(sale.status);
  const about = sale.brand === "TARAVILLE" ? sale.unit_label : house;
  return <>
    <div className={pageHeaderClass}>
      <div className="grid gap-1"><BackLink href="/sales">โครงการ</BackLink><h1>{sale.customer_name}</h1>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="flex items-center gap-1.5 font-semibold"><BrandMark brand={sale.brand} />{sale.code}</span>
          {about && <span className="text-muted-foreground">{about}</span>}
          <Status tone={caseStatusTones[sale.status]}>{caseStatusLabels[sale.status]}</Status>
        </div></div>
      {menu.length > 0 && <HeaderMenu label="จัดการโครงการ" items={menu} />}
    </div>
    {navigation}
    {showProgress && current >= 0 && <ol className={stepsClass} aria-label="สถานะงาน">{flow.map((status, index) =>
      <li key={status} data-done={index < current} aria-current={index === current ? "step" : undefined}>{caseStatusLabels[status as SalesCase["status"]]}</li>)}</ol>}
  </>;
}
