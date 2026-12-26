import type { ReactNode } from "react"

/** The page of one customer or one project: the work on the left, what people look up on the right. Too narrow for both, the right side follows the left. */
export function DetailColumns({ side, children }: { side: ReactNode; children: ReactNode }) {
  return <div className="@container/detail">
    <div className="grid items-start gap-5 @min-[800px]/detail:grid-cols-[minmax(0,1fr)_18rem]">
      <div className="grid min-w-0 gap-5">{children}</div>
      <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,18rem),1fr))] items-start gap-4">{side}</div>
    </div>
  </div>
}

export function SideCard({ title, children }: { title: string; children: ReactNode }) {
  return <section className="grid gap-3 rounded-lg border bg-card px-4 py-4 text-sm [&_p]:m-0">
    <h2 className="m-0 text-sm font-semibold">{title}</h2>
    {children}
  </section>
}

export function SideRows({ rows }: { rows: [label: ReactNode, value: ReactNode][] }) {
  return <dl className="m-0 grid gap-1.5">{rows.map(([label, value], index) => <div key={index} className="flex justify-between gap-3">
    <dt className="shrink-0 text-muted-foreground">{label}</dt><dd className="m-0 min-w-0 text-right font-medium wrap-anywhere">{value}</dd>
  </div>)}</dl>
}
