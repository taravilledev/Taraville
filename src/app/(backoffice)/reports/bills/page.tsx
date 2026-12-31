import { Suspense } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/supabase/staff";
import { bangkokToday } from "@/lib/stock/payment-input";
import { billGroup, inPeriod, owed, received, reportDay, reportPeriod } from "@/lib/reports/model";
import { brandLabels } from "@/lib/sales/models";
import type { Brand } from "@/lib/walkin/survey-questions";
import { AppShell } from "@/app/(backoffice)/walkin/app-shell";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { ChipLink, chipRowClass } from "@/components/chip-links";
import { displayAmount } from "../../summary/summary-model";
import { OutputLinks, ReportHeader } from "../report-header";
import { BillControls } from "./bill-controls";
import { BillGuide } from "./bill-guide";
import { billHref, billQuery, loadBills, type BillQuery } from "./bill-query";
import { BillTable, ReceiptTable } from "./paper-tables";

export const metadata = { title: "ใบแจ้งชำระและใบเสร็จ · Taraville Group", robots: { index: false, follow: false } };
type Search = Promise<Record<string, string | string[] | undefined>>;
export default function BillReportPage({ searchParams }: { searchParams: Search }) {
  return <Suspense fallback={<PageSkeleton />}><Bills searchParams={searchParams} /></Suspense>;
}

function Card({ href, isCurrent, dot, title, total, children }: { href: string; isCurrent: boolean; dot: string; title: string; total: string; children: ReactNode }) {
  return <Link href={href} prefetch={false} scroll={false} aria-current={isCurrent ? "true" : undefined}
    className="grid gap-0.5 rounded-md border border-line-strong bg-card px-5 py-4 text-foreground no-underline hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary aria-[current]:border-primary aria-[current]:bg-primary-tint aria-[current]:shadow-[inset_0_0_0_1px_var(--primary)] max-md:px-3.5 max-md:py-2.5">
    <span className="flex items-center gap-2 text-sm font-semibold"><span className={`size-2.5 shrink-0 rounded-xs ${dot}`} aria-hidden="true" />{title}</span>
    <strong className="text-2xl tabular-nums">{displayAmount(total)}</strong>
    <span className="flex flex-wrap gap-x-3 text-sm text-muted-foreground">{children}</span>
  </Link>;
}

const papers = (count: number) => `${count.toLocaleString("th-TH")} ใบ`;

/** The three periods people ask for, and the one that came with the address when it is another. */
function periodOptions(query: BillQuery, today: string) {
  const month = reportPeriod({}, today), last = reportPeriod({ at: month.prev.from.slice(0, 7) }, today), year = reportPeriod({ by: "year" }, today);
  const options = [{ query: "", label: `เดือนนี้ (${month.short})` }, { query: last.query, label: `เดือนที่แล้ว (${last.short})` }, { query: year.query, label: `ปีนี้ (${year.short})` }];
  const current = query.period.mode === "custom" ? "custom" : query.isThisMonth ? "" : query.period.query;
  if (current !== "custom" && !options.some(option => option.query === current)) options.push({ query: current, label: query.period.label });
  return { options, current, from: query.period.from, to: query.period.to > today && query.period.from <= today ? today : query.period.to };
}

async function Bills({ searchParams }: { searchParams: Search }) {
  const { supabase, staff } = await requireStaff();
  if (staff.role !== "executive") notFound();
  const today = bangkokToday();
  const query = billQuery(await searchParams, today);
  const { all, found } = await loadBills(supabase, query);
  const late = all.bills.filter(bill => billGroup(bill, today) === "late");
  const isBills = query.show === "bills";
  const rows = isBills ? found.bills : found.receipts;
  const note = query.q ? `พบ ${papers(rows.length)} รวม ${displayAmount(isBills ? owed(found.bills) : received(found.receipts))}` : isBills ? `ค้างอยู่ ณ วันนี้ ${reportDay(today)} รวมใบที่ออกทุกเดือน` : undefined;
  // Everything the form does not hold itself travels as a hidden field.
  const hidden = { ...(isBills ? {} : { show: "receipts" }), ...(query.brand && { brand: query.brand }) };

  return <AppShell staff={staff} wide><div className="grid gap-4">
    <ReportHeader current="/reports/bills" note={<p>หน่วยบาท ใบแจ้งชำระคือใบเรียกเก็บตามงวดและค่าออกแบบ ไม่รวมใบวางบิลงานเพิ่ม</p>}>
      <BillGuide /><OutputLinks csvHref={billHref(query, {}, "/reports/bills/export")} printHref={billHref(query, {}, "/reports/bills/print")} />
    </ReportHeader>
    <nav aria-label="แบรนด์" className={chipRowClass}>
      <ChipLink href={billHref(query, { brand: undefined })} isCurrent={!query.brand}>ทั้งหมด</ChipLink>
      {(Object.keys(brandLabels) as Brand[]).map(brand => <ChipLink key={brand} href={billHref(query, { brand })} isCurrent={query.brand === brand}>{brandLabels[brand]}</ChipLink>)}
    </nav>
    <nav aria-label="หัวข้อ" className="grid gap-3 max-md:gap-2 md:grid-cols-2">
      <Card href={billHref(query, { show: "bills" })} isCurrent={isBills} dot="bg-warn" title="ออกใบแจ้งชำระแล้ว ยังไม่ได้รับเงิน" total={owed(all.bills)}>
        <span>{papers(all.bills.length)}</span>{late.length > 0 && <span className="font-semibold text-danger-ink">เกินกำหนด {papers(late.length)} {displayAmount(owed(late))}</span>}
      </Card>
      <Card href={billHref(query, { show: "receipts" })} isCurrent={!isBills} dot="bg-success-ink" title="ออกใบเสร็จแล้ว" total={received(all.receipts)}>
        <span>{papers(all.receipts.length)}</span><span>{query.period.mode === "custom" ? query.period.label : query.period.short}</span>
      </Card>
    </nav>
    <section aria-label={isBills ? "ใบแจ้งชำระที่ยังไม่ได้รับเงิน" : "ใบเสร็จที่ออกแล้ว"} className="overflow-hidden rounded-md border bg-card">
      <div className="flex flex-wrap items-center gap-3 px-5 py-3 max-md:border-b max-md:px-3.5">
        <BillControls key={`${query.show} ${query.brand} ${query.period.query}`} q={query.q} hidden={isBills && !query.isThisMonth ? { ...hidden, ...Object.fromEntries(new URLSearchParams(query.period.query)) } : hidden} periods={isBills ? undefined : periodOptions(query, today)} />
        {note && <p className="m-0 text-sm text-muted-foreground" role="status">{note}</p>}
      </div>
      {rows.length === 0 ? <p className="m-0 border-t px-5 py-8 text-center text-muted-foreground max-md:border-t-0">
        {query.q ? "ไม่พบใบที่ตรงกับคำค้น ลองพิมพ์เลขที่ใบ รหัสโครงการ หรือชื่อลูกค้า" : isBills ? "รับเงินครบทุกใบแล้ว ไม่มีใบแจ้งชำระที่ค้างอยู่" : `ไม่มีใบเสร็จ${inPeriod(query.period)}`}</p>
        : isBills ? <BillTable bills={found.bills} today={today} /> : <ReceiptTable receipts={found.receipts} />}
    </section>
  </div></AppShell>;
}
