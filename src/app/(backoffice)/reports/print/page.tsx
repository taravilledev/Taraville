import { Suspense } from "react";
import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/supabase/staff";
import { bangkokToday } from "@/lib/stock/payment-input";
import { costGroupLabel } from "@/lib/stock/cost-view";
import { BILL_GROUPS, costLines, moneyLines, receiptLines, reportDay, reportPeriod, salesLines, siteLines, sumCents, type BillGroup, type Pair } from "@/lib/reports/model";
import { brandLabels } from "@/lib/sales/models";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { displayAmount } from "../../summary/summary-model";
import { loadCompany } from "../company-query";
import { amount, count } from "../money";
import { paperTable, ReportPaper } from "../report-paper";

export const metadata = { title: "พิมพ์รายงานบริษัท · Taraville Group", robots: { index: false, follow: false } };
type Search = Promise<Record<string, string | string[] | undefined>>;
export default function ReportPrintPage({ searchParams }: { searchParams: Search }) {
  return <Suspense fallback={<PageSkeleton />}><Paper searchParams={searchParams} /></Suspense>;
}

/** A name, then amounts. The last row is the total when `total` is given. */
function Lines({ title, head, rows, total }: { title: string; head: ReactNode[]; rows: { key: string; cells: ReactNode[] }[]; total?: ReactNode[] }) {
  const cells = (values: ReactNode[]) => values.map((value, index) => index === 0 ? <th key={index} scope="row">{value}</th> : <td key={index} className="num">{value}</td>);
  return <section><h2 className="mb-1.5!">{title}</h2><table className={paperTable}>
    <thead><tr>{head.map((name, index) => <th key={index} className={index === 0 ? undefined : "num"}>{name}</th>)}</tr></thead>
    <tbody>{rows.map(row => <tr key={row.key}>{cells(row.cells)}</tr>)}</tbody>
    {total && <tfoot><tr>{cells(total)}</tr></tfoot>}
  </table></section>;
}

async function Paper({ searchParams }: { searchParams: Search }) {
  const { supabase, staff } = await requireStaff();
  if (staff.role !== "executive") notFound();
  const today = bangkokToday();
  const period = reportPeriod(await searchParams, today);
  const report = await loadCompany(supabase, period);
  const { received, refunded, spent, left } = moneyLines(report);
  const receipts = receiptLines(report), costs = costLines(report), sites = siteLines(report);
  const open = (Object.keys(BILL_GROUPS) as BillGroup[]).map(key => ({ key, ...report.open[key] }));
  const pair = (line: Pair) => [amount(line.now), amount(line.prev)];
  const heads = [period.short, period.prev.short];
  return <ReportPaper staff={staff} backHref={`/reports?${period.query}`} title={`รายงานบริษัท ${period.label}`} scope="บ้านคุณภาพ และ ธาราวิลล์"
    made={<><p>จัดทำเมื่อ {reportDay(today)} โดย {staff.full_name}</p><p>{period.isRunning && "ข้อมูลถึงวันนี้ "}หน่วยบาท</p></>}>
    <Lines title="เงินรับและค่าใช้จ่าย" head={[<span key="name" className="sr-only">รายการ</span>, ...heads]}
      rows={[{ key: "received", cells: ["รับเงินจากลูกค้า", ...pair(received)] }, { key: "refunded", cells: ["คืนเงินลูกค้า", ...pair(refunded)] }, { key: "spent", cells: ["ค่าใช้จ่ายก่อสร้าง", ...pair(spent)] }]}
      total={["เงินรับหักต้นทุนก่อสร้าง (ไม่ใช่กำไร)", displayAmount(left.now), displayAmount(left.prev)]} />
    <div className="together grid grid-cols-2 items-start gap-6">
      <Lines title="ออกใบแจ้งชำระแล้ว ยังไม่ได้รับเงิน" head={[`ณ ${reportDay(today)}`, "ใบ", "ยอดค้าง"]} rows={open.map(row => ({ key: row.key, cells: [BILL_GROUPS[row.key], count(row.count), amount(row.cents)] }))}
        total={["รวม", count(open.reduce((sum, row) => sum + row.count, 0)), displayAmount(sumCents(open.map(row => row.cents)))]} />
      <Lines title="ออกใบเสร็จแล้ว" head={[period.short, "ใบ", "ยอด"]} rows={receipts.map(row => ({ key: row.brand, cells: [brandLabels[row.brand], count(row.count), amount(row.cents)] }))}
        total={["รวม", count(receipts.reduce((sum, row) => sum + row.count, 0)), displayAmount(received.now)]} />
    </div>
    <Lines title="งานขาย" head={[period.short, "บ้านคุณภาพ", "ธาราวิลล์", "รวม", period.prev.short]}
      rows={salesLines(report).map(line => ({ key: line.key, cells: [line.label, ...[line.bkp, line.trv, line.now, line.prev].map(value => line.isMoney ? amount(value) : count(Number(value)))] }))} />
    {report.now.people.length > 0 && <Lines title="ผลงานแต่ละคน" head={["ผู้ดูแล", "Lead ใหม่", "เปิดโครงการ", "เซ็นสัญญา", "มูลค่าที่เซ็น", "เงินรับ"]}
      rows={report.now.people.map(person => ({ key: person.id, cells: [person.name, count(person.leads), count(person.opened), count(person.signed), amount(person.signed_cents), amount(person.received_cents)] }))} />}
    <div className="together grid grid-cols-2 items-start gap-6">
      <Lines title="ค่าใช้จ่ายก่อสร้าง" head={["กลุ่ม", ...heads]} rows={costs.map(line => ({ key: line.group, cells: [costGroupLabel[line.group], ...pair(line)] }))} total={["รวม", displayAmount(spent.now), displayAmount(spent.prev)]} />
      {sites.length > 0 && <Lines title="ค่าใช้จ่ายตามไซต์" head={["ไซต์", ...heads]} rows={sites.map(site => ({ key: site.id, cells: [site.site_name ?? site.code, ...pair(site)] }))} />}
    </div>
  </ReportPaper>;
}
