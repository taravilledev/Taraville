import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { modeQuery, PERIOD_MODES, reportDay, type PeriodMode, type ReportPeriod } from "@/lib/reports/model";
import { ChipLink } from "@/components/chip-links";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const step = "inline-flex size-(--control-h) items-center justify-center rounded-sm text-foreground hover:bg-accent focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-primary";

/** The period of the whole page: one step back or forward, another length, or two chosen days. */
export function PeriodBar({ period, today }: { period: ReportPeriod; today: string }) {
  const isCustom = period.mode === "custom";
  return <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2.5">
    {isCustom ? <form key={period.query} action="/reports" className="flex flex-wrap items-center gap-2 max-md:w-full">
      <input type="hidden" name="by" value="custom" />
      <label className="flex items-center gap-2 text-sm max-md:flex-1 max-md:basis-full"><span className="max-md:w-8">จาก</span><Input type="date" name="from" defaultValue={period.from} required /></label>
      <label className="flex items-center gap-2 text-sm max-md:flex-1 max-md:basis-full"><span className="max-md:w-8">ถึง</span><Input type="date" name="to" defaultValue={period.to} required /></label>
      <Button type="submit" variant="outline" className="max-md:w-full">แสดง</Button>
    </form> : <div className="flex min-w-58 items-center justify-between rounded-sm border border-line-strong bg-card max-md:w-full">
      <Link className={step} href={`/reports?${period.back}`} prefetch={false} scroll={false} aria-label={`${PERIOD_MODES[period.mode]}ก่อนหน้า`}><ChevronLeft size={18} aria-hidden="true" /></Link>
      <strong className="text-sm">{period.label}</strong>
      {period.forward ? <Link className={step} href={`/reports?${period.forward}`} prefetch={false} scroll={false} aria-label={`${PERIOD_MODES[period.mode]}ถัดไป`}><ChevronRight size={18} aria-hidden="true" /></Link>
        : <span className={`${step} pointer-events-none opacity-30`} aria-hidden="true"><ChevronRight size={18} /></span>}
    </div>}
    <nav aria-label="ความยาวของช่วง" className="flex flex-wrap items-center gap-2">
      {(Object.keys(PERIOD_MODES) as PeriodMode[]).map(mode => <ChipLink key={mode} href={`/reports?${modeQuery(period, mode, today)}`} isCurrent={period.mode === mode} className="max-md:px-3.5">{PERIOD_MODES[mode]}</ChipLink>)}
    </nav>
    <p className="m-0 flex flex-wrap gap-x-3 text-sm text-muted-foreground"><span>เทียบกับ {period.prev.short}</span>{period.isRunning && <span>ข้อมูลถึงวันนี้ {reportDay(today)}</span>}</p>
  </div>;
}
