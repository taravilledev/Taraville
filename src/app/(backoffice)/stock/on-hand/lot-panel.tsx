import Link from "next/link";
import { secondaryActionClass } from "@/components/action-link-styles";
import { Panel } from "@/components/panel";
import { formatMoney } from "@/lib/sales/money";
import { sharePercent } from "@/lib/stock/cost-view";
import type { OnHandRow, OpenLot } from "@/lib/stock/issue";
import { formatThaiDate } from "@/lib/stock/opening-input";

export function LotPanel({ product, lots, canIssue }: { product: OnHandRow; lots: OpenLot[]; canIssue: boolean }) {
  const qty = (value: string) => Number(value).toFixed(product.qty_decimals);
  return <Panel aria-labelledby="open-lots">
    <h2 id="open-lots" className="m-0 text-base font-bold">{product.name}</h2>
    {lots.length === 0 ? <p className="text-muted-foreground">ไม่มีล็อตที่เหลือ</p> : <>
      <p className="m-0 mt-1 text-sm text-muted-foreground">เบิกครั้งต่อไปจะตัดจากล็อตที่ 1 ก่อน</p>
      <ol className="m-0 mt-4 grid list-none gap-4 p-0">{lots.map((lot, index) => <li key={lot.id} className="flex gap-3 text-sm">
        <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full bg-primary-tint text-xs font-bold text-primary">{index + 1}</span>
        <div className="min-w-0 flex-1">
          <p className="m-0 flex flex-wrap justify-between gap-x-2"><span className="font-semibold">เหลือ {qty(lot.open_qty)} {product.unit}</span>
            {lot.unit_cost_pre_vat_cents && <span className="tabular-nums">{formatMoney(lot.unit_cost_pre_vat_cents)} / {product.unit}</span>}</p>
          <span aria-hidden="true" className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-secondary"><span className="block h-full rounded-full bg-primary" style={{ width: `${sharePercent(lot.open_qty, lot.quantity)}%` }} /></span>
          <p className="m-0 mt-1 text-xs text-muted-foreground">{lot.doc_number ?? "-"} · {formatThaiDate(lot.fifo_at)} · รับ {qty(lot.quantity)}</p>
        </div>
      </li>)}</ol>
    </>}
    <p className="mt-4 mb-0 text-sm text-muted-foreground">ยอดยกมาถูกเบิกก่อนเสมอ แล้วตามด้วยล็อตที่รับก่อน</p>
    {canIssue && <Link className={`${secondaryActionClass} mt-3 w-full justify-center`} prefetch={false} href={`/stock/issue?product=${product.id}`}>เบิกสินค้านี้</Link>}
  </Panel>;
}
