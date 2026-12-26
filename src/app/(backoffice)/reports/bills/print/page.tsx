import { Suspense } from "react";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/supabase/staff";
import { bangkokToday } from "@/lib/stock/payment-input";
import { billGroup, daysBetween, owed, paidPart, received, reportDay } from "@/lib/reports/model";
import { paymentMethods } from "@/lib/sales/financial-models";
import { brandLabels } from "@/lib/sales/models";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { displayAmount } from "../../../summary/summary-model";
import { amount } from "../../money";
import { paperTable, ReportPaper } from "../../report-paper";
import { billHref, billQuery, loadBills } from "../bill-query";

export const metadata = { title: "พิมพ์ใบแจ้งชำระและใบเสร็จ · Taraville Group", robots: { index: false, follow: false } };
type Search = Promise<Record<string, string | string[] | undefined>>;
export default function BillPrintPage({ searchParams }: { searchParams: Search }) {
  return <Suspense fallback={<PageSkeleton />}><Paper searchParams={searchParams} /></Suspense>;
}

function Heading({ title, count, total }: { title: string; count: number; total: string }) {
  return <div className="heading mb-1.5 flex items-baseline justify-between gap-3"><h2>{title}</h2><strong className="text-md tabular-nums">{count.toLocaleString("th-TH")} ใบ {displayAmount(total)}</strong></div>;
}

// Both lists on one print, whichever one was open: a paper cannot be switched.
async function Paper({ searchParams }: { searchParams: Search }) {
  const { supabase, staff } = await requireStaff();
  if (staff.role !== "executive") notFound();
  const today = bangkokToday();
  const query = billQuery(await searchParams, today);
  const { found: { bills, receipts } } = await loadBills(supabase, query);
  const late = bills.filter(bill => billGroup(bill, today) === "late");
  return <ReportPaper staff={staff} isLandscape backHref={billHref(query)} title="สรุปใบแจ้งชำระและใบเสร็จ"
    scope={<>{query.brand ? brandLabels[query.brand] : "บ้านคุณภาพ และ ธาราวิลล์"}{query.q && ` เฉพาะที่ค้นหา “${query.q}”`}</>} made={<p>พิมพ์เมื่อ {reportDay(today)} หน่วยบาท</p>}>
    <section>
      <Heading title={`ออกใบแจ้งชำระแล้ว ยังไม่ได้รับเงิน ณ ${reportDay(today)}`} count={bills.length} total={owed(bills)} />
      {bills.length === 0 ? <p>ไม่มีใบแจ้งชำระที่ค้างอยู่</p> : <table className={paperTable}>
        <thead><tr><th>ครบกำหนด</th><th>เกิน (วัน)</th><th>ลูกค้า</th><th>โครงการ</th><th>เลขที่ใบ</th><th>ค่าอะไร</th><th className="num">ยอดในใบ</th><th className="num">รับแล้ว</th><th className="num">รอยืนยัน</th><th className="num">ยังไม่ได้รับ</th></tr></thead>
        <tbody>{bills.map(bill => <tr key={bill.document_id}>
          <td className="whitespace-nowrap">{reportDay(bill.due_date)}</td><td>{Math.max(0, daysBetween(bill.due_date, today)) || "–"}</td><td>{bill.customer}</td><td className="whitespace-nowrap">{bill.code}</td><td className="whitespace-nowrap">{bill.number}</td><td>{bill.label}</td>
          <td className="num">{displayAmount(bill.billed_cents)}</td><td className="num">{amount(paidPart(bill))}</td><td className="num">{amount(bill.waiting_cents)}</td><td className="num font-semibold">{displayAmount(bill.outstanding_cents)}</td>
        </tr>)}</tbody>
        {late.length > 0 && <tfoot><tr><td className="num" colSpan={10}>เกินกำหนด {late.length.toLocaleString("th-TH")} ใบ {displayAmount(owed(late))}</td></tr></tfoot>}
      </table>}
    </section>
    <section>
      <Heading title={`ออกใบเสร็จแล้ว ${query.period.label}`} count={receipts.length} total={received(receipts)} />
      {receipts.length === 0 ? <p>ไม่มีใบเสร็จในช่วงนี้</p> : <table className={paperTable}>
        <thead><tr><th>วันที่รับเงิน</th><th>ลูกค้า</th><th>โครงการ</th><th>เลขที่ใบเสร็จ</th><th>ค่าอะไร</th><th>จ่ายตามใบแจ้งชำระ</th><th>จ่ายด้วย</th><th className="num">จำนวนเงิน</th></tr></thead>
        <tbody>{receipts.toReversed().map(receipt => <tr key={receipt.document_id}>
          <td className="whitespace-nowrap">{reportDay(receipt.paid_date)}</td><td>{receipt.customer}</td><td className="whitespace-nowrap">{receipt.code}</td><td className="whitespace-nowrap">{receipt.number}</td><td>{receipt.label}</td>
          <td>{receipt.bills.join(", ") || "ไม่มีใบแจ้งชำระ"}</td><td>{paymentMethods[receipt.method]}</td><td className="num font-semibold">{displayAmount(receipt.amount_cents)}</td>
        </tr>)}</tbody>
      </table>}
    </section>
  </ReportPaper>;
}
