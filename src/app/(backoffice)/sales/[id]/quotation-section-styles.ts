// Utility class sets for the BKP quotation section (was quotation-section.module.css).
const surface = "rounded-md border bg-card p-5 [overflow-wrap:anywhere] max-[640px]:p-4"
export const section = "grid min-w-0 gap-4 [&_:is(h2,h3,p)]:m-0"
export const header = "flex flex-wrap items-center justify-between gap-3 [&>a]:py-2 [&>a]:text-primary"
export const latest = `${surface} grid gap-4 [&_h3]:text-md [&_h3]:font-semibold`
export const accepted = `${surface} flex flex-wrap items-center justify-between gap-3 [&_h3]:text-md [&_h3]:font-semibold [&_p]:mt-1`
export const history =
  `${surface} [&_summary]:cursor-pointer [&_summary]:py-2 [&_summary]:font-semibold [&_summary:focus-visible]:outline-2 [&_summary:focus-visible]:outline-offset-4 [&_summary:focus-visible]:outline-primary ` +
  "[&_ul]:m-0 [&_ul]:mt-3 [&_ul]:list-none [&_ul]:p-0 [&_li]:flex [&_li]:flex-wrap [&_li]:items-center [&_li]:justify-between [&_li]:gap-3 [&_li]:border-t [&_li]:py-4 " +
  "[&_h3]:text-md [&_p]:mt-2 [&_p]:text-muted-foreground"
export const eyebrow = "text-sm text-muted-foreground"
export const facts = "m-0 grid grid-cols-[repeat(auto-fit,minmax(min(100%,8.5rem),1fr))] gap-x-5 gap-y-3 [&>div]:min-w-0 [&_dd]:m-0 [&_dd]:font-semibold [&_dt]:mb-0.5 [&_dt]:text-xs [&_dt]:text-muted-foreground"
export const amount = "text-lg font-bold"
export const next = "grid gap-3 border-t pt-4"
export const actions = "flex flex-wrap gap-3 max-[640px]:w-full max-[640px]:[&_a]:w-full"
