import Link from "next/link";
import { DataRow, DataTable, RowLink } from "@/components/data-table";
import { Status } from "@/components/status";
import { TabCount, tabLinksClass } from "@/components/tab-links";
import { billStateLabel, signedMoney, vatModeLabel } from "@/lib/stock/bill-labels";
import type { stockBills } from "@/lib/stock/bills";
import { formatThaiDate } from "@/lib/stock/opening-input";
import { BILL_TABS, destinations, type BillTab } from "./bill-list";

type Bills = NonNullable<Awaited<ReturnType<typeof stockBills>>>["bills"];
const tone = { draft: "waiting", confirmed: "success", reversed: "inactive" } as const;
const wide = "@max-[768px]/data-table:basis-full";

/** `bills` are the rows the filters leave, of every state: the tabs count them and `tab` picks the ones shown. */
export function BillTable({ bills, tab, names, href }: { bills: Bills; tab: BillTab; names: Map<string, string>; href: (tab: BillTab) => string }) {
  const rows = bills.filter(bill => tab === "all" || bill.state === tab);
  const hasStatus = tab === "all" || tab === "reversed";
  return <DataTable label="ตารางบิลซื้อ" tabs={<nav className={tabLinksClass} aria-label="สถานะ">
    {BILL_TABS.map(([value, label]) => <Link key={value} href={href(value)} prefetch={false} scroll={false} aria-current={value === tab ? "page" : undefined}>
      {label}<TabCount>{bills.filter(bill => value === "all" || bill.state === value).length}</TabCount></Link>)}
  </nav>}>
    <thead><tr><th scope="col">เลขที่</th><th scope="col">ผู้ขาย</th><th scope="col">ส่งไป</th>{hasStatus && <th scope="col">สถานะ</th>}<th scope="col">บันทึกโดย</th><th scope="col" className="text-end!">ยอดรวม</th></tr></thead>
    <tbody>
      {rows.length === 0 && <tr><td colSpan={hasStatus ? 6 : 5} className={`${wide} text-muted-foreground`}>ไม่พบบิลที่ค้นหา</td></tr>}
      {rows.map(bill => <DataRow key={bill.id}>
        <td className={wide}><RowLink href={`/stock/bills/${bill.id}`} className="font-semibold">{bill.number ?? "ร่าง · ยังไม่มีเลข"}</RowLink>
          <span className="block text-xs text-muted-foreground">{bill.bill_date ? formatThaiDate(bill.bill_date) : "-"}</span></td>
        <td className={wide}>{bill.supplier_name ?? "-"}<span className="block text-xs text-muted-foreground">{bill.supplier_bill_no ?? "-"}</span>
          {bill.duplicate_acknowledged && <span className="block text-xs text-warn-ink">เลขบิลซ้ำ · ยืนยันแล้วว่าไม่ใช่บิลเดียวกัน</span>}</td>
        <td className={wide}>{destinations(bill, names)}</td>
        {hasStatus && <td><Status tone={tone[bill.state]}>{billStateLabel[bill.state]}</Status></td>}
        <td className="text-muted-foreground @min-[768px]/data-table:text-foreground">{bill.created_by_name ?? "-"}</td>
        <td className="text-end! tabular-nums whitespace-nowrap @max-[768px]/data-table:ms-auto">{bill.total_cents ? signedMoney(bill.total_cents) : "-"}
          <span className="block text-xs text-muted-foreground">{bill.vat_mode ? vatModeLabel[bill.vat_mode] : "-"}</span></td>
      </DataRow>)}
    </tbody>
  </DataTable>;
}
