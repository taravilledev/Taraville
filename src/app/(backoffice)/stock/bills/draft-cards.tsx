import Link from "next/link";
import { secondaryActionClass } from "@/components/action-link-styles";
import { signedMoney } from "@/lib/stock/bill-labels";
import type { stockBills } from "@/lib/stock/bills";
import { formatThaiDate } from "@/lib/stock/opening-input";
import { destinations } from "./bill-list";

type Drafts = NonNullable<Awaited<ReturnType<typeof stockBills>>>["bills"];

/** Drafts of every month: nothing else on the page may hide one that still has to be confirmed. */
export function DraftCards({ drafts, names }: { drafts: Drafts; names: Map<string, string> }) {
  return <section className="mt-6" aria-labelledby="draft-bills">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h2 id="draft-bills" className="m-0 text-base font-bold">ร่างที่รอยืนยัน</h2>
      <p className="m-0 text-sm text-muted-foreground">ของยังไม่เข้าคลังและยังไม่ลงต้นทุน</p>
    </div>
    <ul className="m-0 mt-3 grid list-none gap-3 p-0 md:grid-cols-2">{drafts.map(bill => <li key={bill.id} className="min-w-0 rounded-lg border border-warn-line bg-card p-4 text-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0"><p className="m-0 font-semibold">{bill.supplier_name ?? "ยังไม่ระบุผู้ขาย"}</p>
          <p className="m-0 text-xs text-muted-foreground">{[bill.supplier_bill_no, bill.bill_date && formatThaiDate(bill.bill_date)].filter(Boolean).join(" · ") || "-"}</p></div>
        {bill.total_cents && <p className="m-0 text-base font-bold whitespace-nowrap tabular-nums">{signedMoney(bill.total_cents)}</p>}
      </div>
      {bill.duplicate_acknowledged && <p className="m-0 mt-1 text-warn-ink">เลขบิลซ้ำ · ยืนยันแล้วว่าไม่ใช่บิลเดียวกัน</p>}
      <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0"><p className="m-0">ส่งไป {destinations(bill, names)}</p><p className="m-0 text-xs text-muted-foreground">บันทึกโดย {bill.created_by_name ?? "-"}</p></div>
        <Link className={secondaryActionClass} href={`/stock/bills/${bill.id}`} prefetch={false}>ตรวจและยืนยัน</Link>
      </div>
    </li>)}</ul>
  </section>;
}
