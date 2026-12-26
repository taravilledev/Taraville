import Link from "next/link";
import { chartTicks, monthName, reportPeriod, type CompanyReport, type ReportPeriod } from "@/lib/reports/model";
import { cn } from "@/lib/utils";
import { displayAmount } from "../summary/summary-model";

const MILLION = 1_000_000;
const SERIES = [["received_cents", "รับเงินจากลูกค้า", "bg-success-ink"], ["spent_cents", "ค่าใช้จ่ายก่อสร้าง", "bg-spent"]] as const;

export function Legend() {
  return <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0">{SERIES.map(([key, label, fill]) => <li key={key} className="flex items-center gap-2"><span className={`size-2.5 rounded-xs ${fill}`} aria-hidden="true" />{label}</li>)}</ul>;
}

/** Received beside spent for the twelve months of the year. A month opens the whole report for that month. */
export function MonthChart({ months, period, today }: { months: CompanyReport["months"]; period: ReportPeriod; today: string }) {
  const year = Number(months[0].month.slice(0, 4)) + 543;
  const ticks = chartTicks(months);
  if (!ticks.length) return <p className="m-0 grid min-h-40 place-content-center text-center text-sm text-muted-foreground">ปี {year} ยังไม่มีเงินรับและค่าใช้จ่ายก่อสร้าง</p>;
  const top = ticks[ticks.length - 1];
  const inMillions = top >= MILLION;
  const height = (cents: string) => `${Math.max(0, Number(cents) / 100 / top * 100)}%`;
  return <div className="grid gap-1.5 text-sm">
    <Legend />
    <p className="m-0 text-muted-foreground">กดเดือนในกราฟเพื่อดูตัวเลขทั้งหน้าของเดือนนั้น</p>
    <div className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
      <div className="relative h-45 text-xs" aria-hidden="true">
        {/* The widest label holds the column open; the others sit on their lines. */}
        <span className="invisible">{ticks.map(tick => <span key={tick} className="block h-0 whitespace-nowrap">{tickText(tick, inMillions)}</span>)}</span>
        {ticks.map(tick => <span key={tick} className="absolute end-0 translate-y-1/2 whitespace-nowrap" style={{ bottom: `${tick / top * 100}%` }}>{tickText(tick, inMillions)}</span>)}
      </div>
      <div className="relative">
        <div className="absolute inset-x-0 top-0 h-45" aria-hidden="true">{ticks.map(tick => <span key={tick} className={cn("absolute inset-x-0 border-t", tick === 0 && "border-muted-foreground")} style={{ bottom: `${tick / top * 100}%` }} />)}</div>
        <ol className="relative m-0 grid list-none grid-cols-12 p-0">
          {months.map((row, index) => {
            const first = `${row.month}-01`;
            const isShown = period.mode !== "year" && period.from.slice(0, 7) <= row.month && row.month <= period.to.slice(0, 7);
            const bars = <><span className="flex h-45 items-end justify-center gap-0.5">{SERIES.map(([key, , fill]) => <span key={key} className={cn("w-[38%] max-w-3.5 rounded-t-xs", fill, BigInt(row[key]) > 0 && "min-h-0.5")} style={{ height: height(row[key]) }} />)}</span>
              <span className={cn("block py-1.5 text-center text-xs max-md:text-[11px]", isShown && "font-semibold text-primary")}>{monthName(first)}</span></>;
            if (first > today) return <li key={row.month} className="text-muted-foreground">{bars}</li>;
            const month = reportPeriod({ at: row.month }, today);
            return <li key={row.month} className="group relative">
              <Link href={`/reports?${month.query}`} prefetch={false} scroll={false} aria-current={isShown ? "true" : undefined}
                aria-label={`${month.label} ${SERIES.map(([key, label]) => `${label} ${displayAmount(row[key])}`).join(" ")}`}
                className="block rounded-sm text-foreground no-underline hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary aria-[current]:bg-primary-tint">{bars}</Link>
              <div aria-hidden="true" className={cn("pointer-events-none absolute bottom-full z-10 mb-1 hidden w-max rounded-sm border bg-card px-3 py-2 text-xs shadow-md group-focus-within:grid group-hover:grid", index < 4 ? "start-0" : index > 7 ? "end-0" : "start-1/2 -translate-x-1/2")}>
                <strong>{month.label}</strong>
                {SERIES.map(([key, label, fill]) => <span key={key} className="flex items-center gap-2"><span className={`size-2 rounded-xs ${fill}`} />{label}<span className="ms-auto ps-3 font-semibold tabular-nums">{displayAmount(row[key])}</span></span>)}
              </div>
            </li>;
          })}
        </ol>
      </div>
    </div>
    <p className="m-0 text-xs text-muted-foreground">{inMillions && <span className="md:hidden">หน่วยล้านบาท </span>}ปี {year}</p>
  </div>;
}

function tickText(tick: number, inMillions: boolean) {
  if (!inMillions || tick === 0) return tick.toLocaleString("th-TH");
  return <>{(tick / MILLION).toLocaleString("th-TH")}<span className="max-md:hidden"> ล้าน</span></>;
}
