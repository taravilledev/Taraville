import type { ReactNode } from "react"

import { BackLink } from "@/components/back-link"
import { cn } from "@/lib/utils"

/** A list beside the record picked from it. Too narrow for both, it shows the list, and the record once the address names one (`isPicked`). */
export function ListDetail({ list, detail, isPicked, backHref, backLabel, className }: { list: ReactNode; detail: ReactNode; isPicked: boolean; backHref: string; backLabel: string; className?: string }) {
  return <div className="@container/list-detail">
    <div className={cn("grid items-start gap-5 @min-[768px]/list-detail:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]", className)}>
      <div className={cn("min-w-0", isPicked && "@max-[768px]/list-detail:hidden")}>{list}</div>
      <div className={cn("min-w-0", !isPicked && "@max-[768px]/list-detail:hidden")}>
        <div className="mb-3 @min-[768px]/list-detail:hidden"><BackLink href={backHref}>{backLabel}</BackLink></div>
        {detail}
      </div>
    </div>
  </div>
}
