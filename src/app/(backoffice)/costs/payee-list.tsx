import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { signedMoney } from "@/lib/stock/bill-labels";
import { costHref, thaiShortDate, type CostFilters } from "@/lib/stock/cost-view";
import type { CostList } from "@/lib/stock/costs";
import { waitingTag, withheldText, type OpenRow } from "./cost-table";

/** One line per payee, largest first. Opening one shows its rows; the open payee lives in the URL so the view can be shared. */
export function PayeeList({ filters, list, opened, open }: { filters: CostFilters; list: CostList; opened: CostList | null; open: OpenRow }) {
  return <ul className="m-0 list-none border-t border-line-strong p-0 text-sm">
    {list.payees.map(item => {
      const key = item.payee ?? "";
      const isOpen = filters.payee === key;
      return <li key={key} className="border-b last:border-b-0">
        <Link prefetch={false} scroll={false} aria-expanded={isOpen} href={costHref(filters, { payee: isOpen ? undefined : key })}
          className="flex items-start gap-3 rounded-sm px-5 py-3 text-foreground no-underline hover:bg-background max-md:px-4">
          <ChevronRight size={16} aria-hidden className={cn("mt-0.5 shrink-0 text-muted-foreground", isOpen && "rotate-90")} />
          <span className="min-w-0 flex-1"><span className="block font-semibold [overflow-wrap:anywhere]">{item.payee ?? "ไม่มีผู้รับเงิน (ของที่เบิกจากคลัง)"}</span>
            <span className="block text-xs text-foreground/75">{item.count.toLocaleString("th-TH")} รายการ ล่าสุด {thaiShortDate(item.last_date)}</span></span>
          <span className="text-md font-semibold tabular-nums">{signedMoney(item.amount_cents)}</span>
        </Link>
        {isOpen && opened && <ul className="m-0 list-none bg-background p-0 ps-12 pe-5 max-md:ps-4 max-md:pe-4">
          {opened.rows.map(row => {
            const href = open(row);
            const text = row.detail ?? row.category_label ?? "ดูรายการ";
            const withheld = withheldText(row);
            return <li key={row.id} className="grid grid-cols-[5.5rem_minmax(0,1fr)_auto] items-baseline gap-x-3 border-t py-2">
              <span className="whitespace-nowrap">{thaiShortDate(row.cost_date)}</span>
              <span className="min-w-0 [overflow-wrap:anywhere]">{href ? <Link href={href} prefetch={false}>{text}</Link> : text}{!row.is_paid && <> {waitingTag}</>}
                {!filters.project && <span className="block text-xs text-foreground/75">{row.site_name ?? row.project_code}</span>}</span>
              <span className="text-end tabular-nums">{signedMoney(row.amount_cents)}{withheld && <span className="block text-xs text-foreground/75">{withheld}</span>}</span>
            </li>;
          })}
          {opened.row_count > opened.rows.length && <li className="border-t py-2 text-foreground/75">แสดง {opened.rows.length} รายการล่าสุดจาก {opened.row_count.toLocaleString("th-TH")}</li>}
        </ul>}
      </li>;
    })}
  </ul>;
}
