import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

/** One card of work on a detail page: its name and state, what is known, then what can be done. `action` is a button for the whole card, at the end of its head. */
export function WorkCard({ id, title, status, action, note, className, children }: { id?: string; title: string; status?: ReactNode; action?: ReactNode; note?: ReactNode; className?: string; children?: ReactNode }) {
  return <section id={id} className={cn("grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-4 scroll-mt-6 rounded-lg border bg-card p-5 max-[640px]:p-4 [&_p]:m-0", className)}>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="grid min-w-0 flex-1 basis-60 gap-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><h2 className="m-0 text-md font-semibold">{title}</h2>{status}</div>
        {note && <p className="text-sm text-muted-foreground">{note}</p>}
      </div>
      {action}
    </div>
    {children}
  </section>
}

/** Facts side by side, as many to a row as fit. */
export function WorkFacts({ rows }: { rows: [label: string, value: ReactNode][] }) {
  return <dl className="m-0 grid grid-cols-[repeat(auto-fit,minmax(min(100%,8.5rem),1fr))] gap-x-5 gap-y-3">{rows.map(([label, value]) => <div key={label} className="min-w-0 wrap-anywhere">
    <dt className="text-xs text-muted-foreground">{label}</dt><dd className="m-0 mt-0.5 font-semibold tabular-nums">{value}</dd>
  </div>)}</dl>
}

/** The buttons under a card's facts; nothing is drawn when the reader has none. */
export function WorkActions({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2 empty:hidden">{children}</div>
}

// The switch follows the table's own width: the left column of a detail page is narrower than a list page.
const tableClass =
  "w-full border-separate border-spacing-0 text-sm [&_small]:block [&_small]:text-xs [&_small]:whitespace-normal [&_small]:text-muted-foreground [&_:is(th,td)]:text-start [&_:is(th,td)]:align-middle [&_tbody_th]:font-normal [&_a:not([data-slot=button])]:hover:underline [&_[data-slot=status]]:whitespace-nowrap " +
  "[&_thead_th]:bg-accent [&_thead_th]:px-3 [&_thead_th]:py-2.5 [&_thead_th]:text-xs [&_thead_th]:font-semibold [&_thead_th]:text-muted-foreground " +
  "[&_tbody_:is(th,td)]:border-t [&_tbody_:is(th,td)]:px-3 [&_tbody_:is(th,td)]:py-2.5 [&_:is(th,td):first-child]:ps-5 [&_:is(th,td):last-child]:pe-5 [&_[data-amount]]:text-end [&_[data-amount]]:whitespace-nowrap [&_[data-amount]]:tabular-nums " +
  "@max-[560px]/work-table:block @max-[560px]/work-table:[&_tbody]:block @max-[560px]/work-table:[&_thead]:sr-only " +
  "@max-[560px]/work-table:[&_tr]:flex @max-[560px]/work-table:[&_tr]:flex-wrap @max-[560px]/work-table:[&_tr]:items-center @max-[560px]/work-table:[&_tr]:gap-x-3 @max-[560px]/work-table:[&_tr]:gap-y-1 @max-[560px]/work-table:[&_tr]:border-t @max-[560px]/work-table:[&_tr]:px-4 @max-[560px]/work-table:[&_tr]:py-3 " +
  "@max-[560px]/work-table:[&_tbody_:is(th,td)]:min-w-0 @max-[560px]/work-table:[&_tbody_:is(th,td)]:border-0 @max-[560px]/work-table:[&_tbody_:is(th,td)]:p-0 @max-[560px]/work-table:[&_tbody_:is(th,td):first-child]:ps-0 @max-[560px]/work-table:[&_tbody_:is(th,td):last-child]:pe-0 @max-[560px]/work-table:[&_tbody_th]:basis-full " +
  "@max-[560px]/work-table:[&_[data-label]]:before:me-1.5 @max-[560px]/work-table:[&_[data-label]]:before:text-xs @max-[560px]/work-table:[&_[data-label]]:before:font-normal @max-[560px]/work-table:[&_[data-label]]:before:text-muted-foreground @max-[560px]/work-table:[&_[data-label]]:before:content-[attr(data-label)] " +
  "@max-[560px]/work-table:[&_td_a:not([data-slot=button])]:inline-flex @max-[560px]/work-table:[&_td_a:not([data-slot=button])]:min-h-(--tap-min) @max-[560px]/work-table:[&_td_a:not([data-slot=button])]:items-center"

/** A table inside a `WorkCard`, edge to edge. Mark amount cells with `data-amount`; below 560px of its own width each row wraps like a card, and a cell that needs its heading there repeats it in `data-label`. */
export function WorkTable({ label, head, children }: { label: string; head: ReactNode; children: ReactNode }) {
  return <div className="@container/work-table -mx-5 overflow-hidden last:-mb-5 last:rounded-b-lg max-[640px]:-mx-4 max-[640px]:last:-mb-4">
    <table className={tableClass} aria-label={label}><thead><tr>{head}</tr></thead><tbody>{children}</tbody></table>
  </div>
}
