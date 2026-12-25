import type { ReactNode } from "react"
import Link from "next/link"

import { cn } from "@/lib/utils"

export const chipRowClass = "flex flex-wrap items-center gap-2"

// One round choice that narrows a list. `count` is the number of rows the choice leaves.
export function ChipLink({ href, isCurrent, count, className, children }: { href: string; isCurrent: boolean; count?: number; className?: string; children: ReactNode }) {
  return <Link href={href} prefetch={false} scroll={false} aria-current={isCurrent ? "true" : undefined}
    className={cn("inline-flex min-h-(--control-h) items-center gap-2 rounded-full border border-line-strong bg-card px-4 text-sm font-medium text-muted-foreground no-underline hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary aria-[current]:border-primary aria-[current]:bg-primary-tint aria-[current]:font-semibold aria-[current]:text-primary", className)}>
    {children}{count !== undefined && <span className="font-semibold tabular-nums">{count.toLocaleString("th-TH")}</span>}
  </Link>
}
