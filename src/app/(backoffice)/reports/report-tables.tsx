import type { ReactNode } from "react";
import Link from "next/link";
import { costGroupLabel, kindText } from "@/lib/stock/cost-view";
import { brandLabels } from "@/lib/sales/models";
import { chipRowClass } from "@/components/chip-links";
import { cn } from "@/lib/utils";
import { BILL_GROUPS, costLines, inPeriod, moneyLines, receiptLines, salesLines, siteLines, sumCents, type BillGroup, type CompanyReport, type Pair, type ReportPeriod } from "@/lib/reports/model";
import { displayAmount } from "../summary/summary-model";
import { amount, count } from "./money";

const card = "overflow-hidden rounded-md border bg-card";
const table = "w-full border-collapse text-sm [&_:is(th,td)]:px-2 [&_:is(th,td)]:py-2.5 [&_:is(th,td)]:text-start [&_:is(th,td)]:align-top [&_:is(th,td):first-child]:ps-5 [&_:is(th,td):last-child]:pe-5 max-md:[&_:is(th,td):first-child]:ps-3.5 max-md:[&_:is(th,td):last-child]:pe-3.5 " +
  "[&_.num]:text-end! [&_.num]:tabular-nums [&_.num]:whitespace-nowrap [&_thead_th]:text-xs [&_thead_th]:font-semibold [&_thead_th]:text-muted-foreground [&_tbody_tr]:border-t [&_tbody_th]:font-normal [&_tfoot_tr]:border-t [&_tfoot_tr:first-child]:border-foreground";
const shadedHead = "[&_thead_tr]:bg-secondary";
const linkClass = "font-semibold text-primary no-underline hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
const papers = (value: number) => `${value.toLocaleString("th-TH")} ใบ`;
const Dot = ({ fill }: { fill: string }) => <span className={`me-2 inline-block size-2.5 rounded-xs ${fill}`} aria-hidden="true" />;

/** This period and the one before it. A phone has no room for the last column, so the amount before sits under the amount now. */
function PairCells({ pair, before, className }: { pair: Pair; before: string; className?: string }) {
  return <><td className={cn("num max-md:pe-3.5!", className)}>{amount(pair.now)}<span className="block text-xs font-normal text-muted-foreground md:hidden">{before} {amount(pair.prev)}</span></td>
    <td className="num text-muted-foreground max-md:hidden">{amount(pair.prev)}</td></>;
}
const PairHead = ({ period }: { period: ReportPeriod }) => <><th className="num max-md:pe-3.5!">{period.short}</th><th className="num max-md:hidden">{period.prev.short}</th></>;

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return <section className="grid gap-3"><div className="flex flex-wrap items-baseline justify-between gap-3"><h2 className="m-0 text-md font-bold md:text-lg">{title}</h2>{action}</div>{children}</section>;
}

export function MoneySection({ report, period, children }: { report: CompanyReport; period: ReportPeriod; children: ReactNode }) {
  const { received, refunded, spent, left } = moneyLines(report);
  const before = period.prev.short;
  return <Section title="เงินรับและค่าใช้จ่าย"><div className={cn(card, "overflow-visible! grid lg:grid-cols-[minmax(0,4fr)_minmax(0,5fr)]")}>
    <div className="max-lg:border-b lg:border-e">
      <table className={table}>
        <thead><tr><th><span className="sr-only">รายการ</span></th><PairHead period={period} /></tr></thead>
        <tbody>
          <tr><th scope="row"><Dot fill="bg-success-ink" />รับเงินจากลูกค้า</th><PairCells pair={received} before={before} className="font-semibold" /></tr>
          <tr><th scope="row">คืนเงินลูกค้า</th><PairCells pair={refunded} before={before} className="font-semibold" /></tr>
          <tr><th scope="row"><Dot fill="bg-spent" />ค่าใช้จ่ายก่อสร้าง</th><PairCells pair={spent} before={before} className="font-semibold" /></tr>
        </tbody>
      </table>
      <div className="grid gap-0.5 border-t border-foreground px-5 py-3.5 max-md:px-3.5">
        <span className="text-sm font-semibold">เงินรับหักต้นทุนก่อสร้าง</span>
        <strong className={cn("text-2xl tabular-nums", left.now.startsWith("-") && "text-danger-ink")}>{displayAmount(left.now)}</strong>
        <span className="text-sm text-muted-foreground">{before} {displayAmount(left.prev)}</span>
        <p className="m-0 text-sm text-muted-foreground">ไม่ใช่กำไร เงินเดือนและค่าสำนักงานไม่ได้บันทึกในระบบนี้</p>
      </div>
    </div>
    <div className="min-w-0 p-5 max-md:p-3.5">{children}</div>
  </div></Section>;
}

function PaperCard({ dot, title, total, note, children, href, link }: { dot: string; title: string; total: string; note: string; children: ReactNode; href: string; link: string }) {
  return <div className={card}>
    <div className="grid gap-0.5 px-5 py-3.5 max-md:px-3.5"><span className="text-sm font-semibold"><Dot fill={dot} />{title}</span><strong className="text-2xl tabular-nums">{displayAmount(total)}</strong><span className="text-sm text-muted-foreground">{note}</span></div>
    <table className={table}><tbody>{children}</tbody></table>
    <div className="border-t px-5 py-1 text-sm max-md:px-3.5"><Link className={cn(linkClass, "inline-flex min-h-(--tap-min) items-center")} href={href} prefetch={false}>{link}</Link></div>
  </div>;
}

export function PaperSection({ report, period }: { report: CompanyReport; period: ReportPeriod }) {
  const { open } = report, { billed } = report.now, receipts = receiptLines(report);
  const openCount = open.late.count + open.soon.count + open.later.count, receiptCount = receipts.reduce((sum, row) => sum + row.count, 0);
  return <Section title="ใบแจ้งชำระและใบเสร็จ"><div className="grid gap-4 md:grid-cols-2">
    <PaperCard dot="bg-warn" title="ออกใบแจ้งชำระแล้ว ยังไม่ได้รับเงิน" total={sumCents([open.late.cents, open.soon.cents, open.later.cents])} note={`${papers(openCount)} ค้างอยู่ ณ วันนี้ รวมใบที่ออกทุกเดือน`}
      href={`/reports/bills?${period.query}`} link={openCount ? `ดูทั้ง ${papers(openCount)}` : "ดูใบแจ้งชำระ"}>
      {(Object.keys(BILL_GROUPS) as BillGroup[]).map(key => <tr key={key} className={cn(key === "late" && open.late.count > 0 && "font-semibold text-danger-ink")}>
        <th scope="row" className={cn(key === "late" && open.late.count > 0 && "font-semibold!")}>{BILL_GROUPS[key]}</th><td className="num">{papers(open[key].count)}</td><td className="num">{amount(open[key].cents)}</td></tr>)}
    </PaperCard>
    <PaperCard dot="bg-success-ink" title="ออกใบเสร็จแล้ว" total={sumCents(receipts.map(row => row.cents))} note={`${papers(receiptCount)} ${inPeriod(period)}`}
      href={`/reports/bills?show=receipts&${period.query}`} link={receiptCount ? `ดูทั้ง ${papers(receiptCount)}` : "ดูใบเสร็จช่วงอื่น"}>
      {receipts.map(row => <tr key={row.brand}><th scope="row">{brandLabels[row.brand]}</th><td className="num">{papers(row.count)}</td><td className="num">{amount(row.cents)}</td></tr>)}
      <tr><th scope="row">ออกใบแจ้งชำระในช่วงเดียวกัน</th><td className="num">{papers(billed.count)}</td><td className="num">{amount(billed.cents)}</td></tr>
    </PaperCard>
  </div></Section>;
}

export function SalesSection({ report, period }: { report: CompanyReport; period: ReportPeriod }) {
  const { people } = report.now;
  return <Section title="งานขาย"><div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.38fr)_minmax(0,1fr)]">
    <div className={cn(card, "overflow-x-auto")}><table className={cn(table, shadedHead)}>
      <thead><tr><th>{period.short}</th><th className="num">บ้านคุณภาพ</th><th className="num">ธาราวิลล์</th><th className="num">รวม</th><th className="num">{period.prev.short}</th></tr></thead>
      <tbody>{salesLines(report).map(line => {
        const text = (value: string) => line.isMoney ? amount(value) : count(Number(value));
        if (!line.isMoney) return <tr key={line.key}><th scope="row">{line.label}</th><td className="num">{text(line.bkp)}</td><td className="num">{text(line.trv)}</td><td className="num font-semibold">{text(line.now)}</td><td className="num text-muted-foreground">{text(line.prev)}</td></tr>;
        const cells: [string, string][] = [["บ้านคุณภาพ", line.bkp], ["ธาราวิลล์", line.trv], ["รวม", line.now], [period.prev.short, line.prev]];
        return [
          <tr key={line.key} className="max-md:hidden"><th scope="row">{line.label}</th><td className="num">{text(line.bkp)}</td><td className="num">{text(line.trv)}</td><td className="num font-semibold">{text(line.now)}</td><td className="num text-muted-foreground">{text(line.prev)}</td></tr>,
          // Four amounts side by side do not fit a phone.
          <tr key={`${line.key} phone`} className="md:hidden"><td colSpan={5}>{line.label}<dl className="m-0 grid gap-0.5 text-xs text-muted-foreground">
            {cells.map(([name, value]) => <div key={name} className="flex justify-between gap-3"><dt>{name}</dt><dd className={cn("m-0 text-sm tabular-nums", name === "รวม" ? "font-semibold text-foreground" : "")}>{text(value)}</dd></div>)}</dl></td></tr>,
        ];
      })}</tbody>
    </table></div>
    {people.length === 0 ? <p className={cn(card, "m-0 px-5 py-6 text-center text-sm text-muted-foreground")}>ไม่มีผลงานของใครในช่วงนี้</p> : <div className={cn(card, "overflow-x-auto")}>
      <table className={cn(table, shadedHead, "max-md:hidden")}>
        <thead><tr><th>ผู้ดูแล</th><th className="num">Lead</th><th className="num">เปิดงาน</th><th className="num">เซ็นสัญญา</th><th className="num">เงินรับ</th></tr></thead>
        <tbody>{people.map(person => <tr key={person.id}><th scope="row" className="break-words">{person.name}</th><td className="num">{count(person.leads)}</td><td className="num">{count(person.opened)}</td>
          <td className="num">{amount(person.signed_cents)}{person.signed > 0 && <span className="block text-xs text-muted-foreground">{person.signed.toLocaleString("th-TH")} สัญญา</span>}</td><td className="num">{amount(person.received_cents)}</td></tr>)}</tbody>
      </table>
      <ul className="m-0 list-none p-0 text-sm md:hidden">{people.map(person => <li key={person.id} className="grid gap-0.5 border-t px-3.5 py-3 first:border-t-0">
        <strong>{person.name}</strong>
        <span className="flex justify-between"><span>Lead {count(person.leads)}</span><span>เปิดโครงการ {count(person.opened)}</span><span>เซ็น {count(person.signed)}</span></span>
        <span className="flex justify-between"><span className="text-muted-foreground">มูลค่าที่เซ็น</span><span className="tabular-nums">{amount(person.signed_cents)}</span></span>
        <span className="flex justify-between"><span className="text-muted-foreground">เงินรับ</span><span className="tabular-nums">{amount(person.received_cents)}</span></span>
      </li>)}</ul>
    </div>}
  </div></Section>;
}

export function CostSection({ report, period, costHref }: { report: CompanyReport; period: ReportPeriod; costHref: string }) {
  const groups = costLines(report), sites = siteLines(report);
  const most = Math.max(1, ...groups.map(line => Number(line.now)));
  const all: Pair = { now: sumCents(groups.map(line => line.now)), prev: sumCents(groups.map(line => line.prev)) };
  const before = period.prev.short;
  return <Section title="ก่อสร้าง" action={<div className={chipRowClass}><Link className={cn(linkClass, "text-sm")} href={costHref} prefetch={false}>ดูค่าใช้จ่ายทุกรายการ</Link></div>}><div className="grid items-start gap-4 md:grid-cols-2">
    <div className={card}><table className={cn(table, shadedHead)}>
      <thead><tr><th>ค่าใช้จ่าย</th><PairHead period={period} /></tr></thead>
      <tbody>{groups.map(line => <tr key={line.group}><th scope="row">{costGroupLabel[line.group]}
        {Number(line.now) > 0 && <span className="mt-1.5 block h-2 min-w-1.5 rounded-e-xs bg-spent" style={{ width: `${Number(line.now) / most * 100}%` }} aria-hidden="true" />}</th><PairCells pair={line} before={before} /></tr>)}</tbody>
      <tfoot><tr className="font-semibold"><th scope="row">รวม</th><PairCells pair={all} before={before} /></tr>
        <tr><td>ยังรอจ่าย ณ วันนี้ {report.to_pay.count.toLocaleString("th-TH")} รายการ</td><td className="max-md:hidden" /><td className="num">{amount(report.to_pay.cents)}</td></tr></tfoot>
    </table></div>
    {sites.length === 0 ? <p className={cn(card, "m-0 px-5 py-6 text-center text-sm text-muted-foreground")}>ไม่มีไซต์ที่มีค่าใช้จ่าย{inPeriod(period)}</p> : <div className={card}><table className={cn(table, shadedHead)}>
      <thead><tr><th>ไซต์</th><PairHead period={period} /></tr></thead>
      <tbody>{sites.map(site => <tr key={site.id}><th scope="row" className="break-words">{site.site_name ?? site.code}
        <span className="block text-xs text-muted-foreground">{kindText(site.cost_kind) || "ยังไม่ระบุประเภทไซต์"}</span></th><PairCells pair={site} before={before} /></tr>)}</tbody>
    </table></div>}
  </div></Section>;
}
