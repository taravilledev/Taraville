// Class sets of DashboardOverview.
export const columns = "grid grid-cols-[minmax(0,1fr)_17rem] items-start gap-5 max-[1100px]:grid-cols-[minmax(0,1fr)]"
export const column = "grid min-w-0 gap-3"
export const heading = "flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 [&_h2]:m-0 [&_h2]:text-base [&_h2]:font-semibold"
export const card = "min-w-0 overflow-hidden rounded-lg border bg-card"
export const groupTitle = "m-0 bg-secondary px-4 py-2 text-xs font-semibold text-muted-foreground"
export const taskRow =
  "grid min-h-(--tap-min) grid-cols-[minmax(0,5fr)_minmax(0,5fr)_8.5rem_1rem] items-center gap-x-3 gap-y-1 border-t px-4 py-2.5 text-sm text-foreground no-underline hover:bg-accent " +
  "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary max-[640px]:grid-cols-[minmax(0,1fr)_auto_1rem]"
export const totals =
  "m-0 px-4 [&>div]:py-3 [&>div+div]:border-t [&_dt]:text-sm [&_dt]:text-muted-foreground [&_dd]:m-0 " +
  "min-[641px]:max-[1100px]:grid min-[641px]:max-[1100px]:grid-cols-3 min-[641px]:max-[1100px]:gap-4 min-[641px]:max-[1100px]:[&>div+div]:border-t-0"
export const leadRow = "flex items-center justify-between gap-3 px-4 py-2.5 not-first:border-t"
export const action =
  "inline-flex min-h-(--tap-min) items-center text-sm font-semibold text-primary no-underline underline-offset-4 hover:underline " +
  "focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-primary"
export const meta = "m-0 text-sm text-muted-foreground"
