import { Suspense } from "react";
import Link from "next/link";
import { requireStockStaff } from "@/lib/supabase/staff";
import { stockAccess } from "@/lib/stock/access";
import { costProjects, type CostProject } from "@/lib/stock/costs";
import { COST_GROUPS, COST_KINDS, companyText, costGroupFill, costGroupLabel, costKindLabel, kindText, parseCostFilters, sharePercent, sumCents, type CostGroup } from "@/lib/stock/cost-view";
import { signedMoney } from "@/lib/stock/bill-labels";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { AppShell } from "@/app/(backoffice)/walkin/app-shell";
import { DataRow, DataTable, RowLink } from "@/components/data-table";
import { ForbiddenNotice } from "@/components/forbidden-notice";
import { pageHeaderClass } from "@/components/page-header";
import { Panel } from "@/components/panel";
import { primaryActionClass, secondaryActionClass } from "@/components/action-link-styles";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";
import { CostFilterForm } from "../cost-filter-form";
import { GroupMark } from "../cost-tabs";

export const metadata = { title: "สรุปทุกโครงการ · ค่าใช้จ่ายก่อสร้าง · Taraville Group", robots: { index: false, follow: false } };
type Search = Promise<Record<string, string | string[] | undefined>>;
export default function CostProjectsPage({ searchParams }: { searchParams: Search }) {
  return <Suspense fallback={<PageSkeleton />}><Projects searchParams={searchParams} /></Suspense>;
}

const cents = (project: CostProject, group: CostGroup) => project[`${group}_cents`];
const moneyClass = "text-end! tabular-nums whitespace-nowrap";

function ShareBar({ project, largest }: { project: CostProject; largest: string }) {
  // Bar length compares Projects, the colours split one Project. The numbers beside it carry the same facts.
  return <span aria-hidden="true" className="flex h-3 gap-0.5">{COST_GROUPS.map(group => {
    const width = sharePercent(cents(project, group), largest);
    return width > 0 && <span key={group} className={cn("min-w-0.5 rounded-[2px]", costGroupFill[group])} style={{ width: `${width}%` }} />;
  })}</span>;
}

async function Projects({ searchParams }: { searchParams: Search }) {
  const { supabase, staff } = await requireStockStaff();
  const access = await stockAccess(supabase);
  if (!access?.view || !access.cost_view) return <AppShell staff={staff}>
    <ForbiddenNotice need="ดูค่าใช้จ่ายก่อสร้างได้เฉพาะผู้ที่ได้รับสิทธิ์ “ดูต้นทุนและยอดเงินในบิลซื้อ”" ask="ขอให้ผู้บริหารตั้งสิทธิ์ให้" backHref="/dashboard" backLabel="กลับหน้าหลัก" />
  </AppShell>;
  const { kind, q } = parseCostFilters(await searchParams);
  const all = await costProjects(supabase);
  // A cancelled Project stays only while it holds money.
  const live = all.filter(item => item.status === "active" || item.row_count > 0);
  const needle = q?.toLowerCase();
  const shown = live.filter(item => (!kind || item.cost_kind === kind) && (!needle || [item.code, item.site_name, item.location].some(text => text?.toLowerCase().includes(needle))));
  const largest = shown.reduce((max, item) => BigInt(item.total_cents) > BigInt(max) ? item.total_cents : max, "0");
  const total = (group?: CostGroup) => signedMoney(sumCents(shown.map(item => group ? cents(item, group) : item.total_cents)));
  return <AppShell staff={staff} wide>
    <div className={pageHeaderClass}>
      <div><h1>สรุปทุกโครงการ</h1><p>ค่าก่อสร้างของแต่ละโครงการ แยกค่าแรงกับค่าวัสดุ รวมรายการที่รอจ่าย · ยอดรวม VAT หลังหัก ณ ที่จ่าย</p></div>
      <div className="flex flex-wrap gap-2"><Link className={secondaryActionClass} href="/costs" prefetch={false}>ดูทุกรายการ</Link>
        {access.receive && live.some(item => item.status === "active") && <Link className={primaryActionClass} href="/costs?drawer=record" prefetch={false}>บันทึกค่าใช้จ่าย</Link>}</div>
    </div>
    {live.length === 0 ? <Panel className="mt-6"><h2>ยังไม่มีโครงการ</h2><p>ลงทะเบียนโครงการก่อน แล้วค่าใช้จ่ายของแต่ละโครงการจะสรุปไว้ที่นี่</p>
      {access.project_maintain && <Link className={`${primaryActionClass} mt-4`} href="/stock/projects" prefetch={false}>ไปหน้าโครงการ</Link>}</Panel> : <>
      <div className="my-4 flex flex-wrap items-center justify-between gap-3">
        <CostFilterForm path="/costs/projects" label="ค้นหาโครงการ" keep={{}} className="flex flex-wrap gap-2">
          <NativeSelect name="kind" aria-label="ประเภทโครงการ" defaultValue={kind ?? ""}><option value="">ทุกประเภท</option>{COST_KINDS.map(item => <option key={item} value={item}>{costKindLabel[item]}</option>)}</NativeSelect>
          <Input type="search" name="q" aria-label="ค้นหารหัสหรือชื่อไซต์" placeholder="ค้นหารหัสหรือชื่อไซต์" defaultValue={q} maxLength={100} autoComplete="off" className="w-56" />
        </CostFilterForm>
        <ul className="m-0 flex list-none flex-wrap gap-x-5 gap-y-1 p-0 text-sm" aria-label="สีของแต่ละกลุ่ม">{COST_GROUPS.map(group => <li key={group} className="flex gap-2"><GroupMark group={group} />{costGroupLabel[group]}</li>)}</ul>
      </div>
      {shown.length === 0 ? <Panel><p className="m-0">ไม่พบโครงการ <Link href="/costs/projects" prefetch={false}>ล้างการค้นหา</Link></p></Panel> : <DataTable label="ค่าใช้จ่ายก่อสร้างแยกตามโครงการ">
        <thead><tr><th scope="col">โครงการ</th><th scope="col">บริษัท, ประเภท</th><th scope="col" className="w-[18%]">สัดส่วน</th>
          {COST_GROUPS.map(group => <th key={group} scope="col" className="text-end!">{costGroupLabel[group]}</th>)}<th scope="col" className="text-end!">รวม</th></tr></thead>
        <tbody>{shown.map(item => <DataRow key={item.id}>
          <td className="@max-[768px]/data-table:basis-full"><RowLink href={`/costs?project=${item.id}`} className="font-semibold underline underline-offset-4">{item.site_name ?? item.code}</RowLink>
            <span className="block text-xs text-foreground/75">{item.site_name && item.code}{item.status === "cancelled" && " ยกเลิกแล้ว"}</span></td>
          <td className="@max-[768px]/data-table:basis-full">{[...new Set([companyText(item.cost_company, item.cost_kind), kindText(item.cost_kind)])].filter(Boolean).join(", ") || <span className="text-foreground/75">ยังไม่ระบุ</span>}</td>
          {item.row_count === 0 ? <td colSpan={5} className="text-foreground/75">ยังไม่มีค่าใช้จ่าย</td> : <>
            <td className="@max-[768px]/data-table:basis-full"><ShareBar project={item} largest={largest} /></td>
            {COST_GROUPS.map(group => <td key={group} className={cn(moneyClass, "@max-[768px]/data-table:flex @max-[768px]/data-table:basis-full @max-[768px]/data-table:justify-between")}>
              <span aria-hidden="true" className="@min-[768px]/data-table:hidden">{costGroupLabel[group]}</span>{cents(item, group) === "0" ? "–" : signedMoney(cents(item, group))}</td>)}
            <td className={cn(moneyClass, "font-semibold @max-[768px]/data-table:flex @max-[768px]/data-table:basis-full @max-[768px]/data-table:justify-between")}>
              <span aria-hidden="true" className="@min-[768px]/data-table:hidden">รวม</span><span>{signedMoney(item.total_cents)}{item.unpaid_cents !== "0" && <span className="block text-xs font-normal text-foreground/75">รอจ่าย {signedMoney(item.unpaid_cents)}</span>}</span></td></>}
        </DataRow>)}
        <tr className="bg-muted font-semibold [&>td:first-child]:rounded-es-lg [&>td:last-child]:rounded-ee-lg"><td>รวม</td><td colSpan={2}>{shown.length.toLocaleString("th-TH")} โครงการ</td>
          {COST_GROUPS.map(group => <td key={group} className={cn(moneyClass, "@max-[768px]/data-table:hidden")}>{total(group)}</td>)}<td className={cn(moneyClass, "@max-[768px]/data-table:ms-auto")}>{total()}</td></tr></tbody>
      </DataTable>}
    </>}
  </AppShell>;
}
