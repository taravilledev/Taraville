// Utility class sets for the project stage bar: equal boxes in one row that scrolls sideways when they do not fit.
export const bar = "flex min-w-0 overflow-x-auto rounded-lg border bg-card"
export const tab =
  "group flex min-h-14 flex-[1_0_auto] flex-col justify-center gap-0.5 whitespace-nowrap border-t-[3px] border-t-line-strong px-3.5 py-2 text-sm text-foreground no-underline hover:bg-muted " +
  "[&+&]:border-l data-[state=done]:border-t-success data-[state=owed]:border-t-warn-ink data-[state=now]:border-t-primary data-[state=stopped]:border-t-muted-foreground data-[state=util]:border-t-transparent " +
  "aria-[current=page]:bg-primary-tint aria-[current=page]:font-semibold aria-[current=page]:text-primary " +
  "focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-primary"
export const badge =
  "grid size-[18px] flex-none place-items-center rounded-full bg-muted text-xs leading-none font-bold text-muted-foreground " +
  "group-data-[state=done]:bg-success group-data-[state=done]:text-primary-foreground group-data-[state=now]:bg-primary group-data-[state=now]:text-primary-foreground " +
  "group-data-[state=stopped]:bg-muted-foreground group-data-[state=stopped]:text-primary-foreground " +
  "group-data-[state=owed]:bg-warn-ink group-data-[state=owed]:text-primary-foreground"
export const note = "flex min-h-[18px] items-center gap-1.5 text-xs font-normal text-muted-foreground group-data-[state=owed]:font-semibold group-data-[state=owed]:text-warn-ink"
