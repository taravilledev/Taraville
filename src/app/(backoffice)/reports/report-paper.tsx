import type { ReactNode } from "react";
import type { Staff } from "@/lib/walkin/models";
import { AppShell } from "@/app/(backoffice)/walkin/app-shell";
import { PrintButton } from "@/app/(backoffice)/leads/report/print-button";
import { BackLink } from "@/components/back-link";

// The header row repeats on every sheet and a row never splits. The sheet is plain blocks: a grid that crosses a page draws one section over another.
const printCss = (size: string) => `@media print {
  @page { size: ${size}; margin: 10mm; }
  body { background: white; }
  [data-slot="app-shell"] > :not(:has(#main-content)), [data-slot="app-shell"] footer, .no-print { display: none !important; }
  [data-slot="app-shell"] { display: block; background: white; }
  #main-content { width: 100%; margin: 0; padding: 0; }
  .report-paper { border: 0; padding: 0; max-width: none; overflow: visible; }
  .report-paper table { font-size: 8pt; line-height: 1.5; min-width: 0; }
  .report-paper :is(th, td) { padding-block: 1mm; font-size: inherit; }
  .report-paper thead { display: table-header-group; }
  .report-paper tfoot { display: table-row-group; }
  .report-paper :is(tr, .together) { break-inside: avoid; }
  .report-paper :is(h2, .heading) { break-after: avoid; }
}`;

/** A report on paper: the header, then plain tables. The screen shows the same sheet with a print button above it. */
export function ReportPaper({ staff, isLandscape, backHref, title, scope, made, children }: { staff: Staff; isLandscape?: boolean; backHref: string; title: string; scope: ReactNode; made: ReactNode; children: ReactNode }) {
  return <AppShell staff={staff} wide>
    <style>{printCss(isLandscape ? "A4 landscape" : "A4 portrait")}</style>
    <div className={`no-print mx-auto mb-4 flex flex-wrap items-center justify-between gap-3 ${isLandscape ? "" : "max-w-4xl"}`}><BackLink href={backHref}>รายงาน</BackLink><PrintButton /></div>
    <article className={`report-paper mx-auto space-y-5 overflow-x-auto rounded-md border bg-card p-6 text-sm [&_h2]:m-0 [&_h2]:text-md [&_h2]:font-bold [&_p]:m-0 ${isLandscape ? "" : "max-w-4xl"}`}>
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
        <div><h1 className="m-0 text-xl font-bold">{title}</h1><p>{scope}</p></div>
        <div className="text-end">{made}</div>
      </header>
      {children}
    </article>
  </AppShell>;
}

export const paperTable = "w-full border-collapse text-sm [&_:is(th,td)]:px-1.5 [&_:is(th,td)]:py-1.5 [&_:is(th,td)]:text-start [&_:is(th,td)]:align-top [&_:is(th,td).num]:text-end [&_.num]:tabular-nums [&_.num]:whitespace-nowrap " +
  "[&_thead_th]:border-y [&_thead_th]:border-y-foreground [&_thead_th]:border-b-border [&_thead_th]:text-xs [&_tbody_tr]:border-b [&_tbody_th]:font-normal [&:has(tfoot)_tbody_tr:last-child]:border-foreground [&_tfoot]:font-semibold";
