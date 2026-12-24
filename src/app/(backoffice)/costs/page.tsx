import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStockStaff } from "@/lib/supabase/staff";
import { stockAccess } from "@/lib/stock/access";
import { stockProjects } from "@/lib/stock/projects";
import { costList, costProjects, paymentChoices, type CostProject } from "@/lib/stock/costs";
import { COST_GROUPS, COST_KINDS, companyLabel, companyText, costHref, costKindLabel, kindText, MONTHS, parseCostFilters, periodText, ROW_STEP, sumCents, type CompanyCode, type CostFilters } from "@/lib/stock/cost-view";
import { signedMoney } from "@/lib/stock/bill-labels";
import { bangkokToday } from "@/lib/stock/payment-input";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { AppShell } from "@/app/(backoffice)/walkin/app-shell";
import { ForbiddenNotice } from "@/components/forbidden-notice";
import { Panel } from "@/components/panel";
import { primaryActionClass, secondaryActionClass } from "@/components/action-link-styles";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { editorSetup } from "@/app/(backoffice)/stock/bills/setup";
import { CostFilterForm } from "./cost-filter-form";
import { CostTabs, GroupKey } from "./cost-tabs";
import { CostTable, waitingTag, type OpenRow } from "./cost-table";
import { PayeeList } from "./payee-list";
import { PaymentDrawer } from "./payment-drawer";
import { projectName } from "./project-name";
import { Download, Printer } from "lucide-react";

export const metadata = { title: "ค่าใช้จ่ายก่อสร้าง · Taraville Group", robots: { index: false, follow: false } };
type Search = Promise<Record<string, string | string[] | undefined>>;
export default function CostsPage({ searchParams }: { searchParams: Search }) {
  return <Suspense fallback={<PageSkeleton />}><Costs searchParams={searchParams} /></Suspense>;
}

const PAYEE_ROWS = 200;

/** Years that hold spending, newest first, from the first and last date of each Project shown. */
function spendingYears(projects: CostProject[], chosen?: number) {
  const years = projects.flatMap(item => [item.first_date, item.last_date]).filter(date => date !== null).map(date => Number(date.slice(0, 4)));
  if (chosen) years.push(chosen);
  if (years.length === 0) return [];
  const last = Math.max(...years);
  return Array.from({ length: last - Math.min(...years) + 1 }, (_, index) => last - index);
}

function ScopeFilters({ filters, projects, project }: { filters: CostFilters; projects: CostProject[]; project?: CostProject }) {
  const companies = [...new Set(projects.map(item => item.cost_company))].filter((code): code is CompanyCode => code !== null);
  const years = spendingYears(project ? [project] : projects, filters.year);
  const label = "grid gap-0.5 text-xs text-foreground/75";
  // The search and the open tab stay; a sub-type or payee of the old scope may not exist in the new one.
  return <CostFilterForm key={`${filters.project}|${filters.company}|${filters.kind}|${filters.year}|${filters.month}`} path="/costs" label="เลือกโครงการและช่วงเวลา" className="flex flex-wrap items-end gap-3 max-md:grid max-md:w-full max-md:grid-cols-2"
    keep={{ group: filters.group, status: filters.status, view: filters.view, q: filters.q }}>
    <label className={`${label} max-md:col-span-2`}>โครงการ<NativeSelect name="project" defaultValue={filters.project ?? ""} wrapperClassName="w-56 max-md:w-full">
      <option value="">ทุกโครงการ</option>
      {projects.filter(item => item.status === "active" || item.row_count > 0 || item.id === filters.project).map(item => <option key={item.id} value={item.id}>{projectName(item)}</option>)}
    </NativeSelect></label>
    {!project && <>
      <label className={label}>บริษัท<NativeSelect name="company" defaultValue={filters.company ?? ""} wrapperClassName="w-44 max-md:w-full">
        <option value="">ทุกบริษัท</option>{companies.map(code => <option key={code} value={code}>{companyLabel[code]}</option>)}
      </NativeSelect></label>
      <label className={label}>ประเภท<NativeSelect name="kind" defaultValue={filters.kind ?? ""} wrapperClassName="w-36 max-md:w-full">
        <option value="">ทุกประเภท</option>{COST_KINDS.map(kind => <option key={kind} value={kind}>{costKindLabel[kind]}</option>)}
      </NativeSelect></label></>}
    {years.length > 0 && <label className={label}>ปี<NativeSelect name="year" defaultValue={filters.year ?? ""} wrapperClassName="w-28 max-md:w-full">
      <option value="">ทุกปี</option>{years.map(year => <option key={year} value={year}>{year + 543}</option>)}
    </NativeSelect></label>}
    {filters.year && <label className={label}>เดือน<NativeSelect name="month" defaultValue={filters.month ?? ""} wrapperClassName="w-36 max-md:w-full">
      <option value="">ทุกเดือน</option>{MONTHS.map(month => <option key={month.value} value={month.value}>{month.label}</option>)}
    </NativeSelect></label>}
  </CostFilterForm>;
}

async function Costs({ searchParams }: { searchParams: Search }) {
  const session = await requireStockStaff();
  const { supabase, staff } = session;
  const access = await stockAccess(supabase);
  if (!access?.view || !access.cost_view) return <AppShell staff={staff}>
    <ForbiddenNotice need="ดูค่าใช้จ่ายก่อสร้างได้เฉพาะผู้ที่ได้รับสิทธิ์ “ดูต้นทุนและยอดเงินในบิลซื้อ”" ask="ขอให้ผู้บริหารตั้งสิทธิ์ให้" backHref="/dashboard" backLabel="กลับหน้าหลัก" />
  </AppShell>;
  const parsed = parseCostFilters(await searchParams);
  // One Project already has one company and one type, so the two filters would only hide it.
  const filters: CostFilters = parsed.project ? { ...parsed, company: undefined, kind: undefined } : parsed;
  const isPayeeView = filters.view === "payee";
  const canRecord = access.receive;
  const [projects, list, opened, choices, options] = await Promise.all([
    costProjects(supabase),
    costList(supabase, { ...filters, payee: undefined }, isPayeeView ? 1 : filters.show),
    isPayeeView && filters.payee !== undefined ? costList(supabase, filters, PAYEE_ROWS) : null,
    canRecord ? paymentChoices(supabase) : null,
    canRecord ? stockProjects(supabase) : null,
  ]);
  const project = projects.find(item => item.id === filters.project);
  if (!list || (filters.project && !project)) notFound();

  const all = COST_GROUPS.map(group => list.groups[group]);
  const amount = sumCents(all.map(item => item.amount_cents));
  const unpaid = sumCents(all.map(item => item.unpaid_cents));
  const paid = sumCents([amount, `-${unpaid}`]);
  const unpaidCount = all.reduce((sum, item) => sum + item.unpaid_count, 0);
  const withheld = sumCents(all.map(item => item.withheld_cents));
  const hasSpending = all.some(item => item.count > 0);
  const open: OpenRow = row => row.source === "payment" ? `/costs/payments/${row.doc_id}` : row.source === "issue" ? `/stock/slips/${row.doc_id}`
    : access.receive ? `/costs/bills/${row.doc_id}` : undefined;
  const output = { ...filters, view: undefined, payee: undefined, show: 0 };
  const remaining = list.row_count - list.rows.length;

  const recordable = options?.filter(item => item.status === "active");
  const drawer = choices && recordable && recordable.length > 0 && <PaymentDrawer key={filters.project ?? "all"} projectId={filters.project ?? ""} choices={choices} billSetup={editorSetup(session, access)}
    today={bangkokToday()}
    projects={recordable.map(item => ({
      id: item.id, name: projectName(item), kind: kindText(item.cost_kind), company: companyText(item.cost_company, item.cost_kind),
      plots: item.plots.filter(plot => plot.is_active).map(plot => ({ id: plot.id, name: plot.name })),
    }))} />;

  return <AppShell staff={staff} wide>
    {/* Not pageHeaderClass: it greys every <p> inside it, and the record drawer with its red error text sits in here. */}
    <div className="flex flex-wrap items-start justify-between gap-4 [&_h1]:m-0 [&_h1]:text-title">
      <div><Link href="/costs/projects" prefetch={false}>สรุปทุกโครงการ</Link>
        <h1>ค่าใช้จ่ายก่อสร้าง {project ? project.site_name ?? project.code : "ทุกโครงการ"}</h1></div>
      <div className="flex flex-wrap gap-2 max-md:w-full max-md:[&>*]:flex-1 max-md:[&>button]:order-first max-md:[&>button]:basis-full">
        {hasSpending && <><Link className={secondaryActionClass} prefetch={false} href={costHref(output, {}, "/costs/print")}><Printer aria-hidden="true" />พิมพ์ / PDF</Link>
          <a className={secondaryActionClass} href={costHref(output, {}, "/costs/export")} download><Download aria-hidden="true" />ส่งออก CSV</a></>}
        {drawer}
      </div>
    </div>
    {projects.length === 0 ? <Panel className="mt-6">
      <h2>ยังไม่มีโครงการ</h2><p>ลงทะเบียนโครงการก่อน แล้วกลับมาบันทึกค่าใช้จ่ายที่หน้านี้</p>
      {access.project_maintain && <Link className={`${primaryActionClass} mt-4`} href="/stock/projects" prefetch={false}>ไปหน้าโครงการ</Link>}
    </Panel> : <>
      <div className="mt-4 mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          {hasSpending && <><p className="m-0 text-sm">จ่ายไปแล้ว{filters.year ? ` จากรายการ${filters.month ? "เดือน" : ""}${periodText(filters)}` : "ทั้งหมด"}</p>
            <p className="m-0 text-xl/[1.3] font-bold tabular-nums md:text-[34px]">{signedMoney(paid)} <span className="text-md font-normal">บาท</span></p>
            <p className="m-0 text-sm text-muted-foreground">ยอดรวม VAT หลังหัก ณ ที่จ่าย</p>
            {(unpaidCount > 0 || filters.status) && <p className="m-0 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              {unpaidCount > 0 ? <>{waitingTag}<strong className="font-semibold tabular-nums">{signedMoney(unpaid)} บาท</strong>{unpaidCount.toLocaleString("th-TH")} รายการ</> : "ไม่มีรายการรอจ่ายแล้ว"}
              <Link prefetch={false} scroll={false} href={costHref(filters, { status: filters.status ? undefined : "unpaid", category: undefined, payee: undefined, show: 0 })}>{filters.status ? "ดูทุกรายการ" : "ดูเฉพาะรอจ่าย"}</Link></p>}
            {withheld !== "0" && <p className="m-0 mt-1 text-sm text-foreground/75">ไม่รวมภาษีที่หักไว้ {signedMoney(withheld)} (ยอดก่อนหัก {signedMoney(sumCents([amount, withheld]))})</p>}</>}
          {project && <p className="m-0 mt-1 text-sm">{project.cost_kind ? [...new Set([companyText(project.cost_company, project.cost_kind), kindText(project.cost_kind)])].join(", ") : "ยังไม่ได้ระบุบริษัทและประเภท"}{" "}
            <Link href={`/stock/projects/${project.id}`} prefetch={false}>{access.project_maintain && project.status === "active" ? "แก้ข้อมูลโครงการ" : "ดูโครงการ"}</Link></p>}
        </div>
        <ScopeFilters filters={filters} projects={projects} project={project} />
      </div>
      {!hasSpending && filters.year ? <Panel>
        <h2>ไม่มีค่าใช้จ่ายใน{filters.month ? "เดือน" : ""}{periodText(filters)}</h2>
        <p className="m-0"><Link href={costHref(filters, { year: undefined, month: undefined, status: undefined, show: 0 })} prefetch={false}>ดูทุกปี</Link></p>
      </Panel> : !hasSpending && (filters.company || filters.kind) ? <Panel>
        <h2>ไม่พบรายการตามตัวกรองนี้</h2><p className="m-0">ไม่มีโครงการที่ตรงกับบริษัทและประเภทที่เลือก หรือโครงการเหล่านั้นยังไม่มีค่าใช้จ่าย</p>
        <p className="m-0 mt-3"><Link href="/costs" prefetch={false}>ดูทุกโครงการ</Link></p>
      </Panel> : !hasSpending ? <Panel>
        <h2>ยังไม่มีค่าใช้จ่าย</h2>
        <p className="m-0">{drawer ? "กด “บันทึกค่าใช้จ่าย” ด้านบนเพื่อเพิ่มรายการแรก บิลซื้อและใบเบิกของโครงการจะขึ้นที่หน้านี้เอง" : "รายการจะขึ้นที่นี่เมื่อมีการบันทึกค่าใช้จ่าย บิลซื้อ หรือใบเบิกของโครงการ"}</p>
        {filters.project && <p className="m-0 mt-3"><Link href="/costs" prefetch={false}>ดูทุกโครงการ</Link></p>}
      </Panel> : <>
        <CostTabs filters={filters} list={list} />
        <div className="rounded-md border border-line-strong bg-card md:rounded-t-none">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 max-md:px-4">
            <GroupKey filters={filters} list={list} />
            <div className="flex flex-wrap items-center gap-2 max-md:w-full">
              <CostFilterForm path="/costs" label="ค้นหารายการ" className="max-md:basis-full" keep={{ project: filters.project, company: filters.company, kind: filters.kind, group: filters.group, category: filters.category, year: filters.year?.toString(), month: filters.month?.toString(), status: filters.status, view: filters.view }}>
                <Input type="search" name="q" aria-label="ค้นหารายการหรือผู้รับเงิน" placeholder="ค้นหารายการหรือผู้รับเงิน" defaultValue={filters.q} maxLength={100} autoComplete="off" className="md:w-56" />
              </CostFilterForm>
              <nav aria-label="จัดรายการ" className="inline-flex gap-0.5 rounded-sm bg-muted p-0.5 text-sm [&_a]:inline-flex [&_a]:min-h-(--tap-min) [&_a]:items-center [&_a]:rounded-sm [&_a]:px-3 [&_a]:text-foreground [&_a]:no-underline [&_a[aria-current=page]]:bg-card [&_a[aria-current=page]]:font-semibold">
                <Link className="rounded-sm" prefetch={false} scroll={false} aria-current={isPayeeView ? undefined : "page"} href={costHref(filters, { view: undefined, payee: undefined })}>ตามวันที่</Link>
                <Link className="rounded-sm" prefetch={false} scroll={false} aria-current={isPayeeView ? "page" : undefined} href={costHref(filters, { view: "payee", show: 0 })}>ตามผู้รับเงิน</Link>
              </nav>
            </div>
          </div>
          {list.row_count === 0 ? <p className="m-0 border-t px-5 py-8 text-center">ไม่พบรายการ{filters.q ? ` “${filters.q}”` : ""} <a href={costHref(filters, { q: undefined, category: undefined, group: undefined, status: undefined })}>ดูทุกรายการ</a></p>
            : isPayeeView ? <PayeeList filters={filters} list={list} opened={opened} open={open} />
              : <CostTable list={list} isOneProject={Boolean(project)} open={open} />}
          {!isPayeeView && remaining > 0 && <p className="m-0 border-t py-3 text-center">{list.rows.length >= filters.show && filters.show < 2000
            ? <Link className={secondaryActionClass} prefetch={false} scroll={false} href={costHref(filters, { show: filters.show + ROW_STEP * 2 })}>ดูอีก {Math.min(remaining, ROW_STEP * 2).toLocaleString("th-TH")} รายการ</Link>
            : "หน้านี้แสดงได้ 2,000 รายการ ใช้ตัวกรองหรือส่งออก CSV เพื่อดูที่เหลือ"}</p>}
        </div>
      </>}
    </>}
  </AppShell>;
}
