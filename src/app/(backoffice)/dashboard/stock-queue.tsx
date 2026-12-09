import Link from "next/link";
import { Panel } from "@/components/panel";
import { formatThaiDate } from "@/lib/stock/opening-input";
import { queueQty, type StockQueue } from "@/lib/stock/work-queue";

/** ADR 0072: one row per bill whose warehouse Lots are still open after 14 days. */
export function StockQueueSection({ queue }: { queue: StockQueue }) {
  return <Panel className="min-w-0" aria-labelledby="dashboard-stock-queue">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 id="dashboard-stock-queue">งานสต็อก <span className="font-normal text-muted-foreground">{queue.total_bills ? `${queue.total_bills} บิล` : "ไม่มี"}</span></h2>
        <p className="m-0 text-muted-foreground">ของที่รับเข้าคลังเกิน 14 วันแล้วยังไม่ถูกเบิก · อาจตั้งใจส่งหน้างานแต่ลงปลายทางเป็นคลัง</p>
      </div>
      <Link className="text-primary underline underline-offset-4" href="/stock/on-hand" prefetch={false}>ดูยอดคงเหลือ</Link>
    </div>
    {queue.bills.length === 0 ? <p className="mt-4 mb-0 text-muted-foreground">ไม่มีของค้างในคลังเกิน 14 วัน</p> : <>
      <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[40rem] text-sm">
        <thead><tr className="text-left"><th>จากบิล</th><th>ผู้ขาย</th><th>ของที่ยังอยู่ในคลัง</th><th>ค้างมา</th><th>ทำต่อ</th></tr></thead>
        <tbody>{queue.bills.map(bill => <tr key={bill.id} className="border-t align-top">
          <td className="py-2 pr-2"><Link className="text-primary underline underline-offset-4" href={`/stock/bills/${bill.id}`} prefetch={false}>{bill.number}</Link>
            <div className="text-muted-foreground">{formatThaiDate(bill.confirmed_at)}{bill.confirmed_by_name ? ` · โดย ${bill.confirmed_by_name}` : ""}</div></td>
          <td className="py-2 pr-2">{bill.supplier_name ?? "-"}</td>
          <td className="py-2 pr-2">{bill.lines.map(line => `${line.product_name} ${queueQty(line)}`).join(" · ")}</td>
          <td className="py-2 pr-2 whitespace-nowrap">{bill.days} วัน</td>
          <td className="py-2"><Link className="text-primary underline underline-offset-4" href="/stock/issue" prefetch={false}>เบิกไปหน้างาน</Link></td>
        </tr>)}</tbody>
      </table></div>
      {queue.total_bills > queue.bills.length && <p className="mt-4 mb-0 text-muted-foreground">แสดง {queue.bills.length} จาก {queue.total_bills} บิล ที่ค้างนานที่สุด</p>}
    </>}
  </Panel>;
}
