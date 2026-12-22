import type { ReactNode } from "react";
import Link from "next/link";
import type { AgreementDetail } from "@/lib/sales/agreement-models";
import { downPlan, houseOnTransferDay, houseOutstanding, type DownRow } from "@/lib/sales/down-plan";
import { formatMoney } from "@/lib/sales/money";
import { formatDate, todayInBangkok } from "@/lib/sales/date";
import { panelClass } from "@/components/panel";
import { cn } from "@/lib/utils";

const money = (value: bigint) => formatMoney(value.toString());
const status = (row: DownRow) => row.outstanding > BigInt(0)
  ? row.paid > BigInt(0) ? `ขาด ${money(row.outstanding)}` : row.isLate ? "เลยกำหนด" : row.planDate ? "ยังไม่ถึง" : "ยังไม่ชำระ"
  : row.isMerged ? "รวมวันโอน" : "ครบ";
const cell = "px-4 py-2.5";

/** ADR 0090: the down payments as one plan, with what the customer would owe for the house if they transferred now. */
export function DownPlanPanel({ price, instalments, actions, rowAction, invoiceAction }: {
  price: string; instalments: AgreementDetail["instalments"]; actions: ReactNode; rowAction: (id: string) => ReactNode; invoiceAction?: (documentId: string) => ReactNode;
}) {
  const plan = downPlan(instalments, todayInBangkok());
  if (!plan) return null;
  const due = houseOutstanding(instalments);
  // Once the plan is closed the transfer day has its own amount, the same one its collect box shows.
  const payable = plan.isClosed ? houseOnTransferDay(instalments) : due;
  const invoices = new Map(instalments.map(row => [row.id, row.invoice_document_id]));
  return <section className={cn(panelClass, "@container grid gap-5")} id="down-plan">
    <h2 className="mb-0!">เงินดาวน์และยอดวันโอน</h2>
    <dl className="flex flex-wrap items-end gap-x-6 gap-y-3 tabular-nums">
      <div><dt className="text-muted-foreground">ราคาบ้าน</dt><dd className="text-lg font-semibold">{formatMoney(price)}</dd></div>
      <div><dt className="text-muted-foreground">หัก ชำระแล้ว</dt><dd className="text-lg font-semibold">{money(BigInt(price) - due)}</dd></div>
      {due > payable && <div><dt className="text-muted-foreground">หัก งวดก่อนหน้าที่ยังค้าง</dt><dd className="text-lg font-semibold">{money(due - payable)}</dd></div>}
      <div><dt className="font-semibold text-primary">{plan.isClosed ? "ค่าบ้านที่ต้องชำระวันโอน" : "ถ้าโอนวันนี้ ต้องชำระค่าบ้าน"}</dt>
        <dd className="text-2xl font-bold text-primary">{money(payable)} บาท</dd></div>
    </dl>
    <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1"><h3 className="font-semibold">แผนดาวน์ {plan.rows.length} งวด</h3>
      <p className="tabular-nums">รับแล้ว <strong>{money(plan.paid)}</strong> จาก {money(plan.full)} บาท</p></div>
    <ol className="grid grid-cols-3 gap-x-2 @lg:grid-cols-6 @5xl:grid-cols-12 gap-y-4">{plan.rows.map(row => {
      const isWarned = row.isLate;
      return <li key={row.id} className="min-w-0 text-center text-sm">
        <div aria-hidden="true" className={cn("relative h-16 overflow-hidden rounded-sm border", isWarned ? "border-2 border-warn-ink bg-warn-tint" : row.isMerged ? "border-dashed border-input bg-muted" : "border-input bg-card")}>
          <div className="absolute inset-x-0 bottom-0 bg-primary" style={{ height: `${Number(row.paid * BigInt(100) / row.full)}%` }} /></div>
        <p className="mt-2 font-semibold">งวด {row.number}</p>
        {row.planDate && <p className="text-muted-foreground">{formatDate(row.planDate)}</p>}
        <p className={isWarned ? "font-semibold text-warn-ink" : "text-muted-foreground"}>{status(row)}</p>
      </li>;
    })}</ol>
    {plan.isClosed
      ? <p className="rounded-sm bg-primary-tint p-4 tabular-nums">ปิดแผนดาวน์แล้ว ยอดที่ยังไม่ชำระ <strong>{money(plan.merged)} บาท</strong> รวมอยู่ในยอดวันโอน{plan.outstanding > BigInt(0) && ` และมีดาวน์ค้างจากการแก้ใบเสร็จอีก ${money(plan.outstanding)} บาท`}</p>
      : <p className="tabular-nums">{plan.outstanding === BigInt(0) ? "รับดาวน์ครบทุกงวดแล้ว" : plan.lateCount > 0 ? `เลยกำหนด ${plan.lateCount} งวด รวม ${money(plan.late)} บาท` : "ไม่มีงวดเลยกำหนด"}</p>}
    <div className="flex flex-wrap gap-3 empty:hidden">{actions}</div>
    <details><summary>ดูรายละเอียดทั้ง {plan.rows.length} งวด</summary>
      <div className="overflow-x-auto"><table className="w-full min-w-[38rem] tabular-nums"><thead><tr className="text-muted-foreground">
        {["งวด", "กำหนด"].map(name => <th key={name} scope="col" className={cn(cell, "text-left font-medium")}>{name}</th>)}
        {["ยอดงวด", "รับแล้ว", "ยังไม่ชำระ"].map(name => <th key={name} scope="col" className={cn(cell, "text-right font-medium")}>{name}</th>)}
        {["สถานะ", "ใบแจ้งชำระ"].map(name => <th key={name} scope="col" className={cn(cell, "text-left font-medium")}>{name}</th>)}</tr></thead>
        <tbody>{plan.rows.map(row => { const invoice = invoices.get(row.id); return <tr key={row.id} className="border-t">
          <td className={cell}>{row.number}</td><td className={cell}>{row.planDate ? formatDate(row.planDate) : "ยังไม่ระบุ"}</td>
          <td className={cn(cell, "text-right")}>{money(row.full)}</td><td className={cn(cell, "text-right")}>{money(row.paid)}</td><td className={cn(cell, "text-right")}>{money(row.outstanding)}</td>
          <td className={cell}>{status(row)}</td>
          <td className={cell}>{invoice ? <span className="flex flex-wrap items-center gap-3"><Link href={`/sales/documents/${invoice}`} prefetch={false}>เปิดใบแจ้งชำระ</Link>{invoiceAction?.(invoice)}</span> : rowAction(row.id)}</td></tr>; })}</tbody></table></div>
    </details>
  </section>;
}
