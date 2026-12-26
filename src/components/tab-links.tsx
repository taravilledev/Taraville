// Row of <a> tabs with an underline on aria-current="page" (was .tabs in sales.module.css).
export const tabLinksClass =
  "flex flex-wrap gap-2 border-b [&_a]:inline-flex [&_a]:min-h-(--tap-min) [&_a]:items-center [&_a]:border-b-3 [&_a]:border-transparent [&_a]:px-4 [&_a]:py-2 [&_a]:font-semibold [&_a]:text-muted-foreground [&_a]:no-underline [&_a[aria-current=page]]:border-primary [&_a[aria-current=page]]:text-foreground [&_a:focus-visible]:-outline-offset-2 [&_a:focus-visible]:outline-2 [&_a:focus-visible]:outline-primary"

// The number of rows behind a tab.
export function TabCount({ children }: { children: number }) {
  return <span className="ms-2 min-w-5 rounded-full bg-secondary px-1.5 text-center text-xs font-medium text-muted-foreground tabular-nums">{children.toLocaleString("th-TH")}</span>
}
