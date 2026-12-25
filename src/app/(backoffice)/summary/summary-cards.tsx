import Link from "next/link";
import { collectionShares, displayAmount, summaryHref, type SummaryReport } from "./summary-model";
import { cn } from "@/lib/utils";

const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
const pillClass = `inline-flex min-h-8 items-center rounded-full border px-3 text-sm no-underline ${focusRing}`;
const barTones = ["bg-success-ink", "bg-warn-ink", "bg-line-strong"];
const ZERO = BigInt(0);
const count = (value: number) => value.toLocaleString("th-TH");

export function SummaryCards({ report, params, money }: { report: SummaryReport; params: URLSearchParams; money: string }) {
  const total = (key: string) => report.columns.find(column => column.key === key)?.total ?? null;
  const toggle = (key: string) => summaryHref(params, { money: money === key ? null : key }, "#projects");
  const priced = report.rows.filter(row => row.amounts.value !== null).length;
  const costed = report.rows.filter(row => row.amounts.margin !== null).length;
  const sumCost = report.rows.reduce((sum, { amounts }) => sum + (amounts.material ?? ZERO) + (amounts.labour ?? ZERO) + (amounts.otherCost ?? ZERO), ZERO);
  const margin = total("margin");
  const hasMargin = report.columns.some(column => column.key === "margin");
  const hasPeriod = report.columns.some(column => column.key === "period");
  const overdue = total("overdue") ?? ZERO;
  const boxes = [
    { key: "received", label: "รับแล้ว", note: "หักเงินคืนแล้ว", mark: barTones[0], isFilter: false },
    { key: "billed", label: "ค้างตามบิล", note: overdue > ZERO ? "" : "รวมที่ยังไม่ถึงกำหนด", mark: barTones[1], isFilter: true },
    { key: "unbilled", label: "ยังไม่ออกบิล", note: "รวมค่าออกแบบ", mark: barTones[2], isFilter: true },
    { key: "pending", label: "เงินรอยืนยัน", note: "ยังไม่นับเป็นเงินรับ", mark: "border-2 border-warn-ink", isFilter: true },
  ];
  return <section aria-label="สรุปยอดตามตัวกรอง" className="grid gap-3.5 rounded-lg border bg-card p-4 sm:p-5">
    <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
      <div className="min-w-0">
        <p className="m-0 text-muted-foreground">มูลค่าโครงการ</p>
        <strong className="block text-3xl tabular-nums [overflow-wrap:anywhere]">{displayAmount(total("value"))}</strong>
        <p className="m-0 text-xs text-muted-foreground">{priced < report.rows.length
          ? `${count(priced)} จาก ${count(report.rows.length)} โครงการ อีก ${count(report.rows.length - priced)} โครงการยังไม่มีมูลค่า`
          : `ครบทั้ง ${count(report.rows.length)} โครงการ`}</p>
      </div>
      {hasMargin && <div className="ms-auto text-end">
        <p className="m-0 text-muted-foreground">เงินรับหักต้นทุน</p>
        <strong className={cn("block text-xl tabular-nums", (margin ?? ZERO) < ZERO && "text-danger-ink")}>{displayAmount(margin)}</strong>
        <p className="m-0 text-xs text-muted-foreground">จาก {count(costed)} โครงการที่มีต้นทุน</p>
        <p className="m-0 text-xs text-muted-foreground">ต้นทุน {displayAmount(sumCost)}</p>
      </div>}
    </div>
    <div aria-hidden="true" className="flex h-3.5 gap-0.5 overflow-hidden rounded-full bg-secondary">
      {collectionShares(total("received"), total("billed"), total("unbilled")).map((share, index) =>
        share > 0 && <span key={barTones[index]} className={barTones[index]} style={{ flex: `${share} 1 0` }} />)}
    </div>
    <div className="flex flex-wrap gap-2.5">
      {boxes.map(({ key, label, note, mark, isFilter }) => {
        const isOn = money === key;
        const body = <>
          <span className="flex items-center gap-2 text-muted-foreground"><span aria-hidden="true" className={cn("size-2.5 rounded-[2px]", mark)} />{label}</span>
          <strong className="text-lg tabular-nums [overflow-wrap:anywhere] max-[640px]:text-md">{displayAmount(total(key))}</strong>
          {note && <span className="text-xs text-muted-foreground">{note}</span>}
          {key === "received" && hasPeriod && <span className="text-xs font-semibold text-primary">ในช่วงที่เลือก {displayAmount(total("period"))}</span>}
        </>;
        const bodyClass = "flex flex-col items-start rounded-md text-start text-inherit no-underline";
        return <div key={key} className={cn("flex min-w-0 flex-[1_1_150px] flex-col items-start rounded-lg border px-3.5 py-2", (isOn || (key === "billed" && money === "overdue")) && "border-primary bg-primary-tint")}>
          {isFilter
            ? <Link className={cn(bodyClass, "w-full", focusRing)} href={toggle(key)} prefetch={false} aria-current={isOn ? "true" : undefined}>{body}</Link>
            : <div className={bodyClass}>{body}</div>}
          {key === "billed" && overdue > ZERO && <Link prefetch={false} href={toggle("overdue")} aria-current={money === "overdue" ? "true" : undefined}
            className={cn("inline-flex min-h-8 items-center text-xs font-semibold text-danger-ink", money === "overdue" ? "underline" : "no-underline", focusRing)}>
            เกินกำหนด {displayAmount(overdue)} ›</Link>}
        </div>;
      })}
    </div>
  </section>;
}

// Closeout is shown only when something is owed, and stays clickable while another money filter hides those projects.
export function CloseoutChip({ amount, params, money }: { amount: bigint; params: URLSearchParams; money: string }) {
  if (amount <= BigInt(0)) return null;
  return <div className="flex flex-wrap items-center gap-2 text-sm">
    <span className="text-muted-foreground">โครงการที่ปิดงานแล้ว</span>
    <Link prefetch={false} href={summaryHref(params, { money: money === "closeout" ? null : "closeout" }, "#projects")} aria-current={money === "closeout" ? "true" : undefined}
      className={cn(pillClass, money === "closeout" ? "border-primary bg-primary-tint font-semibold text-primary" : "border-line-strong bg-card text-foreground")}>
      ค้างตามข้อตกลงปิดงาน {displayAmount(amount)}</Link>
    {money && <Link prefetch={false} href={summaryHref(params, { money: null }, "#projects")} className={cn("inline-flex min-h-8 items-center px-2 font-semibold text-primary", focusRing)}>ดูทุกโครงการ</Link>}
  </div>;
}
