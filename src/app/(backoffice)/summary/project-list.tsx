import Link from "next/link";
import type { ReactNode } from "react";
import { DataRow, DataTable, RowLink, SortHeader } from "@/components/data-table";
import { TabCount, tabLinksClass } from "@/components/tab-links";
import { bkpOverviewStages } from "@/lib/sales/bkp-workflow";
import { cn } from "@/lib/utils";
import { amountState, displayAmount, summaryHref, summaryStages, type SummaryReport, type SummarySortKey, type summaryQuery } from "./summary-model";
import * as styles from "./summary-styles";

type Query = Pick<ReturnType<typeof summaryQuery>, "params" | "sort">;
type Row = SummaryReport["rows"][number];
const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
// A number never breaks across lines; only the label before it may wrap, so the table never needs a horizontal scroll.
const nb = (text: string) => <span className="whitespace-nowrap">{text}</span>;
const sub = "block text-xs font-semibold";

function Amount({ columnKey, amount }: { columnKey: Parameters<typeof amountState>[0]; amount: bigint | null }) {
  const isZero = amount === BigInt(0);
  return <span className={styles.money} data-state={amountState(columnKey, amount)}>{isZero ? "–" : nb(displayAmount(amount))}</span>;
}

function MarginCell({ row, isExVat }: { row: Row; isExVat: boolean }) {
  const { margin, income, material, labour, otherCost } = row.amounts;
  if (material === null) return <><span className={styles.money} data-state="quiet">—</span><span className="block text-xs text-muted-foreground">ยังไม่มีต้นทุน</span></>;
  const lines: [string, bigint | null][] = [[isExVat ? "รับก่อน VAT" : "รับแล้ว", income], ["วัสดุ", material], ["ค่าแรง", labour], ["อื่น ๆ", otherCost]];
  return <>
    <span className={cn(styles.money, "font-semibold")} data-state={amountState("margin", margin)}>{nb(displayAmount(margin))}</span>
    {row.isCompleted && <span className={sub}>กำไรขั้นต้น</span>}
    <details className="relative text-xs">
      <summary className={cn("inline-flex min-h-8 cursor-pointer items-center text-primary underline underline-offset-[0.18em]", focusRing)} aria-label={`ดูต้นทุน ${row.code}`}>ดูต้นทุน</summary>
      <dl className="m-0 grid gap-1">{lines.map(([label, amount], index) => <div key={label} className="flex flex-wrap justify-between gap-x-2">
        <dt className="text-muted-foreground">{index ? "− " : ""}{label}</dt><dd className="m-0 tabular-nums">{nb(displayAmount(amount))}</dd>
      </div>)}</dl>
    </details>
  </>;
}

// In the card layout each figure carries its column's name, since the header row is hidden there.
function Cell({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return <td className={cn("text-end @max-[768px]/data-table:basis-[calc(50%-0.25rem)] @max-[768px]/data-table:self-start @max-[768px]/data-table:text-start", className)}>
    <span className="hidden text-xs font-medium text-muted-foreground @max-[768px]/data-table:block">{label}</span>{children}
  </td>;
}

function Identity({ row }: { row: Row }) {
  return <>
    <RowLink className="font-semibold" href={`/sales/${row.id}?tab=money`}>{row.customer || row.code}</RowLink>
    <small className="block text-xs text-muted-foreground">{[row.customer && row.code, row.stage, row.owner].filter(Boolean).join(" · ")}</small>
    {row.amounts.closeout > BigInt(0) && <small className={cn(sub, "text-warn-ink")}>ค้างตามข้อตกลงปิดงาน {nb(displayAmount(row.amounts.closeout))}</small>}
    {row.hasUnknownBalance && <small className="block text-xs text-warn-ink">มียอดที่ยังระบุไม่ได้</small>}
  </>;
}

function Header({ column, query }: { column: { key: SummarySortKey; label: string }; query: Query }) {
  const current = query.sort?.key === column.key ? query.sort.direction : undefined;
  const next = current === "desc" || (!current && column.key === "code") ? "asc" : "desc";
  return <SortHeader href={summaryHref(query.params, { sort: `${column.key}.${next}` }, "#projects")} direction={current}>{column.label}</SortHeader>;
}

function StageTabs({ counts, total, stage, params }: { counts: Record<string, number>; total: number; stage: string; params: URLSearchParams }) {
  const tabs = [{ key: "", label: "ทุกขั้น", count: total }, ...Object.entries(summaryStages).map(([key, label]) => ({ key, label, count: counts[key] ?? 0 }))]
    .filter(tab => tab.count > 0 || tab.key === "" || tab.key === stage || tab.key in bkpOverviewStages || tab.key === "cancelled");
  return <nav aria-label="ขั้นโครงการ" className={cn(tabLinksClass, "gap-0.5 px-3")}>
    {tabs.map(({ key, label, count }) => <Link key={key} prefetch={false} href={summaryHref(params, { stage: key || null }, "#projects")} aria-current={stage === key ? "page" : undefined}>
      {label}<TabCount>{count}</TabCount>
    </Link>)}
  </nav>;
}

export function ProjectList({ report, rows, query, stage, stageCounts, total }: {
  report: SummaryReport; rows: Row[]; query: Query; stage: string; stageCounts: Record<string, number>; total: number;
}) {
  const hasPeriod = report.columns.some(column => column.key === "period");
  return <div className="min-w-0 [&_thead_th:nth-child(n+2)]:text-end">
    <DataTable label="สรุปยอดโครงการ" tabs={<StageTabs counts={stageCounts} total={total} stage={stage} params={query.params} />}>
      <thead><tr>
        <Header column={{ key: "code", label: "โครงการ" }} query={query} />
        <Header column={{ key: "value", label: "มูลค่า" }} query={query} />
        <Header column={{ key: "received", label: "รับแล้ว" }} query={query} />
        <Header column={{ key: "billed", label: "ค้างตามบิล" }} query={query} />
        <Header column={{ key: "unbilled", label: "ยังไม่ออกบิล" }} query={query} />
        {report.hasCost && <Header column={{ key: "margin", label: "เงินรับหักต้นทุน" }} query={query} />}
      </tr></thead>
      <tbody>
        {rows.length === 0 ? <tr><td colSpan={report.hasCost ? 6 : 5} className="@max-[768px]/data-table:basis-full">
          <div className="grid justify-items-center gap-2 p-6 text-center text-muted-foreground">
            <strong className="text-foreground">ไม่พบโครงการตามตัวกรอง</strong>
            <Link className={cn("font-semibold text-primary underline", focusRing)} prefetch={false}
              href={summaryHref(query.params, { q: null, owner: null, money: null, stage: null }, "#projects")}>ล้างตัวกรอง</Link>
          </div>
        </td></tr> : rows.map(row => {
          const { amounts } = row;
          return <DataRow key={row.id}>
            <td className="[overflow-wrap:anywhere] @max-[768px]/data-table:basis-full"><Identity row={row} /></td>
            <Cell label="มูลค่า"><span className="tabular-nums">{nb(displayAmount(amounts.value))}</span></Cell>
            <Cell label="รับแล้ว">
              <Amount columnKey="received" amount={amounts.received} />
              {hasPeriod && <span className={cn(sub, "text-primary")}>ในช่วง {nb(`${amounts.period > BigInt(0) ? "+" : ""}${displayAmount(amounts.period)}`)}</span>}
            </Cell>
            <Cell label="ค้างตามบิล">
              <Amount columnKey="billed" amount={amounts.billed} />
              {amounts.overdue > BigInt(0) && <span className={cn(sub, "text-danger-ink")}>เกินกำหนด {nb(displayAmount(amounts.overdue))}</span>}
              {amounts.pending > BigInt(0) && <span className={cn(sub, "text-warn-ink")}>รอยืนยัน {nb(displayAmount(amounts.pending))}</span>}
            </Cell>
            <Cell label="ยังไม่ออกบิล"><Amount columnKey="unbilled" amount={amounts.unbilled} /></Cell>
            {report.hasCost && <Cell label="เงินรับหักต้นทุน"><MarginCell row={row} isExVat={report.isExVat} /></Cell>}
          </DataRow>;
        })}
      </tbody>
    </DataTable>
  </div>;
}
