import Link from "next/link";
import { secondaryActionClass } from "@/components/action-link-styles";
import { queueQty, type StockQueue } from "@/lib/stock/work-queue";

/** ADR 0072: Executive-only block on /stock/on-hand, one row per product line; the caller hides it when empty. */
export function WorkQueueCard({ queue, canIssue }: { queue: StockQueue; canIssue: boolean }) {
  const rows = queue.bills.flatMap(bill => bill.lines.map(line => ({ bill, line })));
  return <section className="@container/aged mt-6 overflow-hidden rounded-lg border border-warn-line bg-card text-sm" aria-labelledby="stock-work-queue">
    <div className="flex flex-wrap items-center justify-between gap-2 bg-warn-tint px-4 py-3 text-warn-ink">
      <h2 id="stock-work-queue" className="m-0 text-sm font-bold">ของค้างในคลังเกิน 14 วัน</h2>
      <p className="m-0">อาจตั้งใจส่งหน้างานแต่ลงปลายทางเป็นคลัง</p>
    </div>
    <ul className="m-0 list-none p-0">{rows.map(({ bill, line }) => <li key={`${bill.id}-${line.product_id}-${line.open_qty}`}
      className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t px-4 py-2 first:border-t-0 @min-[768px]/aged:grid @min-[768px]/aged:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,.6fr)_9rem]">
      <span className="min-w-0 font-semibold @max-[768px]/aged:basis-full">{line.product_name}</span>
      <span className="tabular-nums">{queueQty(line)}</span>
      <span className="text-muted-foreground">บิล <Link className="underline underline-offset-4" href={`/stock/bills/${bill.id}`} prefetch={false}>{bill.number}</Link></span>
      <span className="font-semibold whitespace-nowrap text-warn-ink">ค้าง {bill.days} วัน</span>
      {canIssue && <Link className={`${secondaryActionClass} justify-self-end @max-[768px]/aged:ms-auto`} href={`/stock/issue?product=${line.product_id}`} prefetch={false}>เบิกไปหน้างาน</Link>}
    </li>)}</ul>
    {queue.total_bills > queue.bills.length && <p className="m-0 border-t px-4 py-3 text-muted-foreground">แสดง {queue.bills.length} จาก {queue.total_bills} บิล ที่ค้างนานที่สุด</p>}
  </section>;
}
