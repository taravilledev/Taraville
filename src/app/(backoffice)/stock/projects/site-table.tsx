import { DataRow, DataTable, RowLink } from "@/components/data-table";
import { signedMoney } from "@/lib/stock/bill-labels";
import { companyText, kindText } from "@/lib/stock/cost-view";
import type { CostProject } from "@/lib/stock/costs";
import type { StockProject } from "@/lib/stock/projects";
import { ShareBar } from "../../costs/share-bar";
import { lacksCostInfo, paidCents } from "./site-rows";

const moneyClass = "text-end! tabular-nums whitespace-nowrap @max-[768px]/data-table:flex @max-[768px]/data-table:basis-full @max-[768px]/data-table:items-center @max-[768px]/data-table:justify-between @max-[768px]/data-table:gap-3";
const wide = "@max-[768px]/data-table:basis-full";
const cardLabel = (text: string) => <span aria-hidden="true" className="text-muted-foreground @min-[768px]/data-table:hidden">{text}</span>;

/** `costs` is null without `cost_view`: the two money columns are then not drawn. */
export function SiteTable({ sites, costs }: { sites: StockProject[]; costs: CostProject[] | null }) {
  const costOf = new Map((costs ?? []).map(item => [item.id, item]));
  const largest = sites.reduce((max, site) => {
    const total = BigInt(costOf.get(site.id)?.total_cents ?? 0);
    return total > max ? total : max;
  }, BigInt(0)).toString();
  return <DataTable label="ตารางไซต์ก่อสร้าง">
    <thead><tr><th scope="col">ไซต์</th><th scope="col">บริษัท, ประเภท</th><th scope="col" className="text-end!">แปลง</th>
      {costs && <><th scope="col" className="w-1/4 text-end!">จ่ายไปแล้ว</th><th scope="col" className="text-end!">รอจ่าย</th></>}</tr></thead>
    <tbody>{sites.map(site => {
      const cost = costOf.get(site.id);
      const owner = [...new Set([companyText(site.cost_company, site.cost_kind), kindText(site.cost_kind)])].filter(Boolean);
      const isOwnerMissing = lacksCostInfo(site);
      return <DataRow key={site.id}>
        <td className={wide}>
          <RowLink href={`/stock/projects/${site.id}`} className="font-semibold">{site.site_name ?? "ยังไม่ตั้งชื่อ"}</RowLink>
          <span className="block text-xs text-muted-foreground">{[site.code, site.location, site.origin === "lead" ? "จากงานขาย" : "จากสต็อก"].filter(Boolean).join(" · ")}</span>
        </td>
        <td className={wide}>
          {isOwnerMissing && <span className="block text-warn-ink">ยังไม่ได้ระบุ</span>}
          {!isOwnerMissing && owner.length === 0 && "-"}
          {owner.map((line, index) => <span key={line} className={index || isOwnerMissing ? "block text-xs text-muted-foreground" : "block"}>{line}</span>)}
        </td>
        <td className="text-end! tabular-nums @max-[768px]/data-table:flex @max-[768px]/data-table:basis-full @max-[768px]/data-table:justify-between">{cardLabel("แปลง")}{site.plots.filter(plot => plot.is_active).length}</td>
        {costs && <>
          <td className={moneyClass}>{cardLabel("จ่ายไปแล้ว")}{!cost || cost.row_count === 0 ? <span className="text-muted-foreground">ยังไม่มีค่าใช้จ่าย</span>
            : <span className="block min-w-0 flex-1">{signedMoney(paidCents(cost.total_cents, cost.unpaid_cents))}<ShareBar project={cost} largest={largest} className="mt-1.5 h-2 justify-end" /></span>}</td>
          <td className={moneyClass}>{cardLabel("รอจ่าย")}{!cost || cost.unpaid_cents === "0" ? "–" : signedMoney(cost.unpaid_cents)}</td>
        </>}
      </DataRow>;
    })}</tbody>
  </DataTable>;
}
