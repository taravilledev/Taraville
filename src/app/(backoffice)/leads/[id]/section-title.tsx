import type { ReactNode } from "react";

export const detailCardClass = "rounded-lg border bg-card";

/** The name of a section above its cards, with at most one link beside it. */
export function SectionTitle({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="mb-2 flex min-h-(--tap-min) flex-wrap items-center justify-between gap-x-4">
    <h2 className="m-0 text-lg font-semibold">{title}</h2>{children}
  </div>;
}
