import type { ReactNode } from "react";
import { RowLink } from "@/components/data-table";
import { Status } from "@/components/status";
import { cn } from "@/lib/utils";
import { signedMoney } from "@/lib/stock/bill-labels";
import { companyLabel, companyText, costGroupLabel, kindText, sumCents, thaiMonth, thaiShortDate } from "@/lib/stock/cost-view";
import type { CostList, CostRow } from "@/lib/stock/costs";
import { GroupMark } from "./cost-tabs";

// The sheet's 12 columns as two-line cells. Below 768px of its own width each row becomes a card: payee and sum first.
const tableClass =
  "w-full table-fixed border-separate border-spacing-0 text-sm @max-3xl/costs:block " +
  "[&_:is(th,td)]:px-3 [&_:is(th,td)]:text-start [&_:is(th,td)]:align-top [&_:is(th,td)]:font-normal [&_:is(th,td)]:[overflow-wrap:anywhere] " +
  "[&_:is(th,td):first-child]:ps-5 [&_:is(th,td):last-child]:pe-5 " +
  "[&_thead_th]:border-y [&_thead_th]:border-line-strong [&_thead_th]:py-2 [&_thead_th]:font-semibold [&_thead_th]:text-xs " +
  "@max-3xl/costs:[&_thead]:absolute @max-3xl/costs:[&_thead]:size-px @max-3xl/costs:[&_thead]:overflow-hidden @max-3xl/costs:[&_thead]:[clip-path:inset(50%)] " +
  "@max-3xl/costs:[&_:is(tbody,tfoot)]:block";
const rowClass =
  "relative hover:bg-background [&>td]:border-b [&>td]:py-2.5 " +
  "@max-3xl/costs:grid @max-3xl/costs:grid-cols-[minmax(0,1fr)_auto] @max-3xl/costs:gap-x-3 @max-3xl/costs:gap-y-1 @max-3xl/costs:border-b @max-3xl/costs:px-4 @max-3xl/costs:py-3 " +
  "@max-3xl/costs:[&>td]:border-0 @max-3xl/costs:[&>td]:p-0!";
const bandClass =
  "bg-primary-tint/60 text-primary [&>:is(th,td)]:border-b [&>:is(th,td)]:border-line-strong [&>:is(th,td)]:py-1.5 " +
  "@max-3xl/costs:flex @max-3xl/costs:flex-wrap @max-3xl/costs:gap-x-3 @max-3xl/costs:border-b @max-3xl/costs:border-line-strong @max-3xl/costs:px-4 @max-3xl/costs:py-1.5 " +
  "@max-3xl/costs:[&>:is(th,td)]:border-0 @max-3xl/costs:[&>:is(th,td)]:p-0! @max-3xl/costs:[&>:last-child]:ms-auto";
const amountClass = "text-end! tabular-nums whitespace-nowrap";

const Second = ({ children }: { children: ReactNode }) => <span className="block text-xs text-foreground/75">{children}</span>;
const docName = { payment: "", bill: "บิลซื้อ", issue: "ใบเบิก" } as const;

/** Where a row opens. Bills and issue slips have pages with their own grants, so a row without the grant is plain text. */
export type OpenRow = (row: CostRow) => string | undefined;

/** "มีบิลภาษี" for a payment, and the document a bill or issue row came from. */
export function rowEvidence(row: CostRow) {
  if (row.tax_bill_company) return `บิลภาษี ${companyLabel[row.tax_bill_company]}`;
  return row.doc_number ? `${docName[row.source]} ${row.doc_number}` : "";
}
export const withheldText = (row: Pick<CostRow, "withheld_cents" | "gross_cents">) =>
  row.withheld_cents === "0" ? "" : `หัก ${signedMoney(row.withheld_cents)} จาก ${signedMoney(row.gross_cents)}`;

export const waitingTag = <Status tone="waiting">รอจ่าย</Status>;

function Row({ row, isOneProject, open }: { row: CostRow; isOneProject: boolean; open: OpenRow }) {
  const href = open(row);
  const evidence = rowEvidence(row);
  const withheld = withheldText(row);
  const detail = row.detail ?? (href ? "ดูรายการ" : "-");
  const owner = [...new Set([companyText(row.cost_company, row.cost_kind), kindText(row.cost_kind)])].filter(Boolean).join(", ");
  return <tr className={rowClass}>
    <td className="@max-3xl/costs:order-3"><span className="font-medium whitespace-nowrap"><span className="sr-only">วันที่เบิก </span>{thaiShortDate(row.cost_date)}</span>
      {isOneProject && row.plot_name && <Second>{row.plot_name}</Second>}</td>
    {!isOneProject && <td className="@max-3xl/costs:order-6 @max-3xl/costs:col-span-2">{[row.site_name ?? row.project_code, row.plot_name].filter(Boolean).join(", ")}
      {owner && <Second>{owner}</Second>}</td>}
    <td className="@max-3xl/costs:order-4 @max-3xl/costs:text-end!"><span className="flex gap-2 @max-3xl/costs:justify-end"><GroupMark group={row.cost_group} /><span className="min-w-0">{row.category_label ?? costGroupLabel[row.cost_group]}
      {row.account_code && <Second>{row.account_code}</Second>}</span></span></td>
    <td className="@max-3xl/costs:order-1 @max-3xl/costs:font-semibold!">{row.payee ?? "-"}
      {row.is_paid ? row.paid_on && <Second>จ่าย {thaiShortDate(row.paid_on)}</Second> : <span className="mt-0.5 block">{waitingTag}</span>}</td>
    <td className="@max-3xl/costs:order-5 @max-3xl/costs:col-span-2">{href ? <RowLink href={href} className="text-foreground">{detail}</RowLink> : detail}
      {evidence && <Second>{evidence}</Second>}</td>
    <td className={cn(amountClass, "@max-3xl/costs:order-2")}><span className="text-md font-semibold">{signedMoney(row.amount_cents)}</span>
      {withheld && <Second>{withheld}</Second>}</td>
  </tr>;
}

/** Rows newest first under month bands. A band's count and sum cover the whole month even when only part of it is on the page. */
export function CostTable({ list, isOneProject, open }: { list: CostList; isOneProject: boolean; open: OpenRow }) {
  const months = list.months.map(item => ({ ...item, rows: list.rows.filter(row => row.cost_date.startsWith(item.month)) })).filter(item => item.rows.length > 0);
  // Columns before the expense column, which carries the counts in the bands and the total row.
  const lead = isOneProject ? 1 : 2;
  const head = (first: string, second?: string) => <>{first}{second && <span className="block font-normal text-foreground/75">{second}</span>}</>;
  return <div className="@container/costs"><table className={tableClass} aria-label="รายการค่าใช้จ่ายก่อสร้าง">
    <thead><tr>
      <th scope="col" className="w-[11%]">{isOneProject ? head("วันที่เบิก", "แปลงที่") : "วันที่เบิก"}</th>
      {!isOneProject && <th scope="col" className="w-[22%]">{head("โครงการ, แปลงที่", "บริษัท, ประเภท")}</th>}
      <th scope="col" className="w-[16%]">{head("ค่าใช้จ่าย", "รหัส")}</th>
      <th scope="col" className="w-[15%]">{head("จ่าย", "วันที่จ่าย")}</th>
      <th scope="col">{head("รายละเอียด", "มีบิลภาษี")}</th>
      <th scope="col" className="w-[16%] text-end!">{head("รวมทั้งหมด", "ภาษีที่หักไว้")}</th>
    </tr></thead>
    {months.map(item => <tbody key={item.month}>
      <tr className={bandClass}><th scope="rowgroup" colSpan={lead} className="font-semibold!">{thaiMonth(item.month)}</th>
        <td colSpan={3}>{item.count.toLocaleString("th-TH")} รายการ</td><td className={cn(amountClass, "font-semibold!")}>{signedMoney(item.amount_cents)}</td></tr>
      {item.rows.map(row => <Row key={row.id} row={row} isOneProject={isOneProject} open={open} />)}
    </tbody>)}
    <tfoot><tr className="font-semibold [&>:is(th,td)]:border-t-2 [&>:is(th,td)]:border-primary [&>:is(th,td)]:py-3 [&>:is(th,td)]:font-semibold! @max-3xl/costs:flex @max-3xl/costs:gap-x-3 @max-3xl/costs:px-4 @max-3xl/costs:[&>:is(th,td)]:border-0 @max-3xl/costs:[&>:is(th,td)]:px-0! @max-3xl/costs:[&>:last-child]:ms-auto">
      <th scope="row" colSpan={lead}>รวม</th><td colSpan={3}>{list.row_count.toLocaleString("th-TH")} รายการ</td>
      <td className={amountClass}>{signedMoney(sumCents(list.months.map(item => item.amount_cents)))}</td></tr></tfoot>
  </table></div>;
}
