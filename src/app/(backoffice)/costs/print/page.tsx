import { Suspense } from "react";
import { notFound } from "next/navigation";
import { requireStockStaff } from "@/lib/supabase/staff";
import { stockAccess } from "@/lib/stock/access";
import { costList, costProjects } from "@/lib/stock/costs";
import { COST_GROUPS, companyLabel, costGroupLabel, costHref, costKindLabel, parseCostFilters, periodText, sumCents, thaiShortDate } from "@/lib/stock/cost-view";
import { signedMoney } from "@/lib/stock/bill-labels";
import { bangkokToday } from "@/lib/stock/payment-input";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { AppShell } from "@/app/(backoffice)/walkin/app-shell";
import { PrintButton } from "@/app/(backoffice)/leads/report/print-button";
import { ForbiddenNotice } from "@/components/forbidden-notice";
import { noticeClass } from "@/components/notice";
import { OUTPUT_LIMIT, outputTotal, SHEET_HEADERS, sheetCells } from "../cost-output";
import { projectName } from "../project-name";
import { BackLink } from "@/components/back-link";

export const metadata = { title: "พิมพ์ค่าใช้จ่ายก่อสร้าง · Taraville Group", robots: { index: false, follow: false } };
type Search = Promise<Record<string, string | string[] | undefined>>;
export default function CostPrintPage({ searchParams }: { searchParams: Search }) {
  return <Suspense fallback={<PageSkeleton />}><Paper searchParams={searchParams} /></Suspense>;
}

// Twelve columns need the long side of the paper. The header row repeats on every sheet and a row never splits.
const printCss = `@media print {
  @page { size: A4 landscape; margin: 10mm; }
  body { background: white; }
  [data-slot="app-shell"] > :not(:has(#main-content)), [data-slot="app-shell"] footer, .no-print { display: none !important; }
  [data-slot="app-shell"] { display: block; background: white; }
  #main-content { width: 100%; margin: 0; padding: 0; }
  .cost-paper { border: 0; padding: 0; overflow: visible; }
  .cost-paper table { font-size: 7.5pt; min-width: 0; }
  .cost-paper thead { display: table-header-group; }
  .cost-paper tfoot { display: table-row-group; }
  .cost-paper tr { break-inside: avoid; }
}`;
const widths = ["10%", "7%", "8%", "7%", "7%", "6%", "9%", "7%", "10%", "9%", "", "9%"];

async function Paper({ searchParams }: { searchParams: Search }) {
  const { supabase, staff } = await requireStockStaff();
  const access = await stockAccess(supabase);
  if (!access?.view || !access.cost_view) return <AppShell staff={staff}>
    <ForbiddenNotice need="ดูค่าใช้จ่ายก่อสร้างได้เฉพาะผู้ที่ได้รับสิทธิ์ “ดูต้นทุนและยอดเงินในบิลซื้อ”" ask="ขอให้ผู้บริหารตั้งสิทธิ์ให้" backHref="/dashboard" backLabel="กลับหน้าหลัก" />
  </AppShell>;
  const filters = { ...parseCostFilters(await searchParams), payee: undefined };
  const [projects, list] = await Promise.all([costProjects(supabase), costList(supabase, filters, OUTPUT_LIMIT)]);
  const project = projects.find(item => item.id === filters.project);
  if (!list || (filters.project && !project)) notFound();
  const subType = list.sub_types.find(item => item.expense_category_id === filters.category);
  const scope = [
    project ? `โครงการ ${projectName(project)}` : "ทุกโครงการ", filters.company && `บริษัท ${companyLabel[filters.company]}`, filters.kind && `ประเภท ${costKindLabel[filters.kind]}`,
    filters.group ? costGroupLabel[filters.group] : `ทุกกลุ่ม (${COST_GROUPS.map(group => costGroupLabel[group]).join(", ")})`, subType?.label, periodText(filters), filters.status && "เฉพาะรายการรอจ่าย", filters.q && `ค้นหา “${filters.q}”`,
  ].filter(Boolean).join(", ");
  const withheld = sumCents(list.rows.map(row => row.withheld_cents));
  const waiting = sumCents(list.rows.filter(row => !row.is_paid).map(row => row.amount_cents));
  return <AppShell staff={staff} wide>
    <style>{printCss}</style>
    <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-3">
      <BackLink href={costHref(filters)}>กลับหน้าค่าใช้จ่ายก่อสร้าง</BackLink><PrintButton disabled={list.row_count === 0} /></div>
    {list.row_count > OUTPUT_LIMIT && <p className={`${noticeClass} mb-4`}>มี {list.row_count.toLocaleString("th-TH")} รายการ หน้านี้แสดง {OUTPUT_LIMIT.toLocaleString("th-TH")} รายการล่าสุด กรุณาเลือกปี โครงการ หรือกลุ่มก่อนพิมพ์</p>}
    <div className="cost-paper overflow-x-auto rounded-md border bg-card p-5">
      <h1 className="m-0 text-lg">สรุปค่าใช้จ่ายก่อสร้าง</h1>
      <p className="m-0 text-sm">{scope}</p>
      <p className="m-0 mb-3 text-sm">{list.row_count.toLocaleString("th-TH")} รายการ พิมพ์วันที่ {thaiShortDate(bangkokToday())}</p>
      {list.row_count === 0 ? <p>ไม่มีรายการตามตัวกรองนี้</p> : <table className="w-full min-w-[68rem] table-fixed border-collapse text-xs [&_:is(th,td)]:border [&_:is(th,td)]:px-1.5 [&_:is(th,td)]:py-1 [&_:is(th,td)]:text-start [&_:is(th,td)]:align-top [&_:is(th,td)]:[overflow-wrap:anywhere]">
        <thead><tr className="bg-muted">{SHEET_HEADERS.map((name, index) => <th key={name} scope="col" style={{ width: widths[index] || undefined }} className={index === SHEET_HEADERS.length - 1 ? "text-end!" : undefined}>{name}</th>)}</tr></thead>
        <tbody>{list.rows.map(row => <tr key={row.id}>{sheetCells(row).map((cell, index) => <td key={SHEET_HEADERS[index]}>{cell}</td>)}
          <td className="text-end! tabular-nums">{signedMoney(row.amount_cents)}</td></tr>)}</tbody>
        <tfoot><tr className="font-semibold"><th scope="row" colSpan={SHEET_HEADERS.length - 1}>รวม{waiting !== "0" && !filters.status && ` (ในนี้รอจ่าย ${signedMoney(waiting)})`}{withheld !== "0" && ` (ไม่รวมภาษีที่หักไว้ ${signedMoney(withheld)})`}</th>
          <td className="text-end! tabular-nums">{signedMoney(outputTotal(list))}</td></tr></tfoot>
      </table>}
    </div>
  </AppShell>;
}
