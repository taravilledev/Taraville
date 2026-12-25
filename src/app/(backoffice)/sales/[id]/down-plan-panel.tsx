import type { ReactNode } from "react";
import Link from "next/link";
import type { AgreementDetail } from "@/lib/sales/agreement-models";
import { downFollowUp, downPlan, houseOnTransferDay, houseOutstanding, type DownRow } from "@/lib/sales/down-plan";
import { formatMoney } from "@/lib/sales/money";
import { formatDate, todayInBangkok } from "@/lib/sales/date";
import { WorkCard, WorkTable } from "@/components/work-card";
import { cn } from "@/lib/utils";

const money = (value: bigint) => formatMoney(value.toString());
const status = (row: DownRow) => row.outstanding > BigInt(0)
  ? row.paid > BigInt(0) ? `ขาด ${money(row.outstanding)}` : row.isLate ? "เลยกำหนด" : row.planDate ? "ยังไม่ถึง" : "ยังไม่ชำระ"
  : row.isMerged ? "รวมวันโอน" : "ครบ";

function FollowRow({ row, note }: { row: DownRow; note: string }) {
  return <li className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-2.5"><strong className="w-16">งวด {row.number}</strong>
    <span className={row.isLate ? "font-semibold text-warn-ink" : "text-muted-foreground"}>{note} {row.planDate ? formatDate(row.planDate) : "ยังไม่ระบุวัน"}</span>
    <span className="ml-auto font-semibold">{row.paid > BigInt(0) && "ขาด "}{money(row.outstanding)} บาท</span></li>;
}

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
  const follow = downFollowUp(plan.rows);
  const parts = [
    { label: "รับแล้ว", amount: plan.paid, colour: "bg-primary" },
    { label: `เลยกำหนด ${plan.lateCount} งวด`, amount: plan.late, colour: "bg-warn-line", isLate: true },
    { label: "ยังไม่ถึงกำหนด", amount: plan.outstanding - plan.late, colour: "bg-muted" },
    { label: "รวมไปวันโอน", amount: plan.merged, colour: "bg-input" },
  ].filter(part => part.amount > BigInt(0));
  return <WorkCard id="down-plan" title="เงินดาวน์และยอดวันโอน">
    <dl className="flex flex-wrap items-end gap-x-6 gap-y-3 tabular-nums">
      <div><dt className="text-muted-foreground">ราคาบ้าน</dt><dd className="text-lg font-semibold">{formatMoney(price)}</dd></div>
      <div><dt className="text-muted-foreground">หัก ชำระแล้ว</dt><dd className="text-lg font-semibold">{money(BigInt(price) - due)}</dd></div>
      {due > payable && <div><dt className="text-muted-foreground">หัก งวดก่อนหน้าที่ยังค้าง</dt><dd className="text-lg font-semibold">{money(due - payable)}</dd></div>}
      <div><dt className="font-semibold text-primary">{plan.isClosed ? "ค่าบ้านที่ต้องชำระวันโอน" : "ถ้าโอนวันนี้ ต้องชำระค่าบ้าน"}</dt>
        <dd className="text-2xl font-bold text-primary">{money(payable)} บาท</dd></div>
    </dl>
    <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1"><h3 className="font-semibold">แผนดาวน์ {plan.rows.length} งวด</h3>
      <p className="tabular-nums">รับแล้ว <strong>{money(plan.paid)}</strong> จาก {money(plan.full)} บาท</p></div>
    <div className="grid gap-2">
      <div aria-hidden="true" className="flex h-3 overflow-hidden rounded-full bg-muted">{parts.map(part =>
        <span key={part.label} className={part.colour} style={{ width: `${Number(part.amount * BigInt(10000) / plan.full) / 100}%` }} />)}</div>
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm tabular-nums">{parts.map(part => <li key={part.label} className={cn("flex items-center gap-2", part.isLate && "font-semibold text-warn-ink")}>
        <span aria-hidden="true" className={cn("size-3 rounded-xs border border-input", part.colour)} />{part.label} {money(part.amount)}</li>)}</ul>
    </div>
    {(follow.late.length > 0 || follow.next) && <ul className="divide-y border-y tabular-nums">
      {follow.late.map(row => <FollowRow key={row.id} row={row} note="เลยกำหนด" />)}
      {follow.moreCount > 0 && <li className="py-2.5 text-warn-ink">เลยกำหนดอีก {follow.moreCount} งวด รวม {money(follow.more)} บาท</li>}
      {follow.next && <FollowRow row={follow.next} note="งวดถัดไป" />}
    </ul>}
    {plan.isClosed
      ? <p className="rounded-sm bg-primary-tint p-4 tabular-nums">ปิดแผนดาวน์แล้ว ยอดที่ยังไม่ชำระ <strong>{money(plan.merged)} บาท</strong> รวมอยู่ในยอดวันโอน{plan.outstanding > BigInt(0) && ` และมีดาวน์ค้างจากการแก้ใบเสร็จอีก ${money(plan.outstanding)} บาท`}</p>
      : plan.lateCount === 0 && <p className="tabular-nums">{plan.outstanding === BigInt(0) ? "รับดาวน์ครบทุกงวดแล้ว" : "ไม่มีงวดเลยกำหนด"}</p>}
    <div className="flex flex-wrap gap-3 empty:hidden">{actions}</div>
    <details open><summary>รายละเอียดทั้ง {plan.rows.length} งวด</summary>
      <div className="mt-3"><WorkTable label="งวดดาวน์" head={<><th scope="col">งวด</th><th scope="col">กำหนด</th><th scope="col" data-amount>ยอดงวด</th><th scope="col" data-amount>รับแล้ว</th>
        <th scope="col" data-amount>ยังไม่ชำระ</th><th scope="col">สถานะ</th><th scope="col">ใบแจ้งชำระ</th></>}>
        {plan.rows.map(row => { const invoice = invoices.get(row.id); return <tr key={row.id}>
          <th scope="row">งวด {row.number}</th><td>{row.planDate ? formatDate(row.planDate) : "ยังไม่ระบุ"}</td>
          <td data-amount data-label="ยอดงวด">{money(row.full)}</td><td data-amount data-label="รับแล้ว">{money(row.paid)}</td><td data-amount data-label="ยังไม่ชำระ">{money(row.outstanding)}</td>
          <td>{status(row)}</td>
          <td>{invoice ? <span className="flex flex-wrap items-center gap-3"><Link href={`/sales/documents/${invoice}`} prefetch={false}>เปิดใบแจ้งชำระ</Link>{invoiceAction?.(invoice)}</span> : rowAction(row.id)}</td></tr>; })}
      </WorkTable></div>
    </details>
  </WorkCard>;
}
