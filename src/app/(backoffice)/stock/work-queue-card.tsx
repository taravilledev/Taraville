import Link from "next/link";
import { Panel } from "@/components/panel";
import { formatThaiDate } from "@/lib/stock/opening-input";
import { queueQty, type StockQueue } from "@/lib/stock/work-queue";

/** ADR 0072: Executive-only card on /stock/on-hand, one row per product line; the caller hides it when empty. */
export function WorkQueueCard({ queue }: { queue: StockQueue }) {
  const rows = queue.bills.flatMap(bill => bill.lines.map(line => ({ bill, line })));
  return <Panel className="mt-6" aria-labelledby="stock-work-queue">
    <h2 id="stock-work-queue">ของค้างในคลังเกิน 14 วัน</h2>
    <p className="text-muted-foreground">ของที่รับเข้าคลังแล้วยังไม่ถูกเบิก อาจเป็นของที่ตั้งใจส่งหน้างานแต่ลงปลายทางเป็นคลัง</p>
    <div className="overflow-x-auto"><table className="w-full min-w-[32rem] text-sm">
      <thead><tr className="text-left"><th>สินค้า</th><th>คงเหลือ</th><th>จากบิล</th><th>ค้างมา</th></tr></thead>
      <tbody>{rows.map(({ bill, line }) => <tr key={`${bill.id}-${line.product_id}-${line.open_qty}`} className="border-t align-top">
        <td className="py-2 pr-2">{line.product_name}</td>
        <td className="py-2 pr-2">{queueQty(line)}</td>
        <td className="py-2 pr-2"><Link className="text-primary underline underline-offset-4" href={`/stock/bills/${bill.id}`} prefetch={false}>{bill.number}</Link> · {formatThaiDate(bill.confirmed_at)}</td>
        <td className="py-2 whitespace-nowrap">{bill.days} วัน</td>
      </tr>)}</tbody>
    </table></div>
    <p className="mt-4 mb-0"><Link className="text-primary underline underline-offset-4" href="/stock/issue" prefetch={false}>เบิกของเหล่านี้ไปหน้างาน →</Link></p>
  </Panel>;
}
