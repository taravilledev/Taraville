import Link from "next/link";
import { Status } from "@/components/status";
import { formatMoney } from "@/lib/sales/money";
import type { OnHandRow } from "@/lib/stock/issue";
import { formatThaiDate } from "@/lib/stock/opening-input";
import { cn } from "@/lib/utils";

const cell = "border-b px-3 py-2.5 align-middle group-last:border-b-0";
const head = "border-b bg-accent px-3 py-2.5 text-xs font-semibold text-muted-foreground";
const extra = "@max-[560px]/stock:hidden";

// Not DataTable: it turns into cards below 768px, and this table shares the width with the lots beside it.
/** Without `href` the rows open nothing (a used-up product has no lots). `shownId` is the row whose lots are beside the table. */
export function StockTable({ rows, hasCost, shownId, href }: { rows: OnHandRow[]; hasCost: boolean; shownId?: string; href?: (id: string) => string }) {
  return <div className="@container/stock overflow-hidden rounded-lg border bg-card">
    <table className="w-full border-separate border-spacing-0 text-sm" aria-label="ตารางของในคลัง">
      <thead><tr><th scope="col" className={`${head} text-start`}>สินค้า</th><th scope="col" className={`${head} text-end`}>คงเหลือ</th>
        {hasCost && <th scope="col" className={`${head} ${extra} text-end`}>มูลค่า (ก่อน VAT)</th>}<th scope="col" className={`${head} ${extra} text-start`}>รับล่าสุด</th></tr></thead>
      <tbody>{rows.map(row => {
        const value = row.value_pre_vat_cents ? formatMoney(row.value_pre_vat_cents) : "-";
        const received = row.last_received_at ? formatThaiDate(row.last_received_at) : "-";
        return <tr key={row.id} className={cn("group relative", href && "hover:bg-accent", row.id === shownId && "@min-[768px]/list-detail:bg-primary-tint")}>
          <td className={cell}>
            {href ? <Link href={href(row.id)} prefetch={false} scroll={false} aria-current={row.id === shownId ? "true" : undefined}
              className="font-semibold text-primary no-underline after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-primary">{row.name}</Link>
              : <span className="font-semibold">{row.name}</span>}
            {!row.is_active && <> <Status tone="inactive">ปิดแล้ว</Status></>}
            <span className="block text-xs text-muted-foreground">{row.lots} ล็อต</span>
            <span className="block text-xs text-muted-foreground @min-[560px]/stock:hidden">รับล่าสุด {received}{hasCost && `, มูลค่า ${value}`}</span>
          </td>
          <td className={`${cell} text-end font-semibold whitespace-nowrap tabular-nums`}>{Number(row.qty).toFixed(row.qty_decimals)} {row.unit}</td>
          {hasCost && <td className={`${cell} ${extra} text-end whitespace-nowrap tabular-nums`}>{value}</td>}
          <td className={`${cell} ${extra} whitespace-nowrap`}>{received}</td>
        </tr>;
      })}</tbody>
    </table>
  </div>;
}
