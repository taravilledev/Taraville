// Utility class sets for the money collection list (was finance-collection.module.css).
export const note = "m-0 text-sm text-muted-foreground"
export const filters =
  "flex flex-wrap gap-2 [&_button]:min-h-(--tap-min) [&_button]:cursor-pointer [&_button]:rounded-full [&_button]:border [&_button]:bg-card [&_button]:px-3 [&_button]:py-1.5 [&_button]:text-sm [&_button]:text-foreground " +
  "[&_button[aria-pressed=true]]:border-primary [&_button[aria-pressed=true]]:bg-accent [&_button[aria-pressed=true]]:font-semibold [&_button[aria-pressed=true]]:text-primary " +
  `[&_span]:ml-1 [&_span]:tabular-nums [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-offset-3 [&_button:focus-visible]:outline-primary`
export const dates = "text-xs text-muted-foreground [&_span]:block"
export const actions = "flex flex-wrap items-center gap-x-3 gap-y-1"
export const history = "w-full text-xs [&_summary]:cursor-pointer [&_summary]:py-2 [&_summary]:text-muted-foreground [&_ul]:m-0 [&_ul]:pl-4 [&_li+li]:mt-2"
