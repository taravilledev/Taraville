import { cn } from "@/lib/utils";
import { COST_GROUPS, costGroupFill, sharePercent, type CostGroup } from "@/lib/stock/cost-view";
import type { CostProject } from "@/lib/stock/costs";

export const groupCents = (project: CostProject, group: CostGroup) => project[`${group}_cents`];

/** Bar length compares sites, the colours split one site. The numbers beside it carry the same facts. */
export function ShareBar({ project, largest, className }: { project: CostProject; largest: string; className?: string }) {
  return <span aria-hidden="true" className={cn("flex h-3 gap-0.5", className)}>{COST_GROUPS.map(group => {
    const width = sharePercent(groupCents(project, group), largest);
    return width > 0 && <span key={group} className={cn("min-w-0.5 rounded-[2px]", costGroupFill[group])} style={{ width: `${width}%` }} />;
  })}</span>;
}
