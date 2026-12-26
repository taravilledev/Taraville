import Link from "next/link";
import { projectOwnershipLabels, groupDashboardProjects, type ProjectOwnership } from "@/app/(backoffice)/dashboard/project-ownership";
import { brandLabels, caseStatusLabels, type CaseListRow } from "@/lib/sales/models";
import { panelClass } from "@/components/panel";
import { tabLinksClass } from "@/components/tab-links";
import { ChipLink, chipRowClass } from "@/components/chip-links";
import { CostFilterForm } from "@/app/(backoffice)/costs/cost-filter-form";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import type { caseWork } from "@/lib/sales/case-work";
import { filterByStage, ProjectTable, StageTabs, type ProjectRow } from "./project-table";

export const caseRowClass = "grid grid-cols-[1fr_auto] items-center gap-3 rounded-md border bg-card p-4 max-[640px]:grid-cols-1 [&_a]:font-bold [&_a]:text-foreground [&_a]:underline-offset-4";
export const projectStatusOptions = { active: "กำลังดำเนินการ", all: "ทั้งหมด", ...caseStatusLabels };
type ProjectFilters = { q?: string; brand?: string; status?: string };

// The work a project can be waiting on. A chosen one replaces each row's next task with that work.
const priorities = [
  { key: "overdue", label: "บิลเกินกำหนด", anchor: "schedule" },
  { key: "pending", label: "เงินรอยืนยัน", anchor: "pending" },
  { key: "quotation", label: "รอลูกค้ายืนยันใบเสนอราคา", anchor: "quotation" },
  { key: "signature", label: "สัญญารอลงนาม", anchor: "contract" },
  { key: "acceptance", label: "งวดรอตรวจรับ", anchor: "schedule" },
  { key: "refunds", label: "งานคืนเงิน", anchor: "refunds" },
] as const;
type Work = ReturnType<typeof caseWork>;
export type ListedProject = Omit<ProjectRow, "href" | "track" | "action" | "waiting_since"> & { work: Work | null };

/** The chosen chip, the rows it leaves and one count of projects per chip. A viewer without financial.view has no work, so no chips. */
export function workQueue(projects: ListedProject[], attention: string) {
  const active = projects.some(row => row.work) ? priorities.find(item => item.key === attention) : undefined;
  const chips = priorities.map(({ key, label }) => ({ key, label, count: projects.filter(row => (row.work?.[key] ?? 0) > 0).length }))
    .filter(chip => chip.count > 0 || chip.key === active?.key);
  const rows = (active ? projects.filter(row => (row.work?.[active.key] ?? 0) > 0) : projects).map(({ work, ...row }): ProjectRow => ({
    ...row, href: `/sales/${row.id}`, waiting_since: work?.waiting_since, track: work?.track ?? null,
    action: !active || !work ? work?.action ?? null : { allowed: true, title: active.label,
      href: active.key === "quotation" || active.key === "signature" ? work.followUp[active.key] ?? `/sales/${row.id}`
        : `/sales/${row.id}?tab=money#${active.key === "overdue" && row.brand === "BAAN_KUNAPAP" && row.status !== "contracted" ? "design-fees" : active.anchor}` }, // before signing only the design fee is billed
  }));
  return { active: active?.key ?? "", chips, rows };
}

export type ListQuery = { brand: string; status: string; q: string; attention: string; stage: string; ownership: ProjectOwnership; page?: number };

export function salesHref(basePath: string, { brand, status, q, attention, stage, ownership, page = 1 }: ListQuery) {
  const params = new URLSearchParams();
  if (ownership !== "all") params.set("ownership", ownership);
  if (brand) params.set("brand", brand);
  if (status !== "active") params.set("status", status);
  if (q) params.set("q", q);
  if (attention) params.set("attention", attention);
  if (stage) params.set("stage", stage);
  if (page > 1) params.set("page", String(page));
  return `${basePath}${params.size ? `?${params}` : ""}`;
}

/** Work chips, then brand, search and status. */
export function ProjectFilters({ query, chips, basePath }: { query: ListQuery; chips: ReturnType<typeof workQueue>["chips"]; basePath: string }) {
  const { brand, status, q, attention, stage, ownership } = query;
  const brands = [{ value: "", label: "ทั้งสองแบรนด์" }, ...Object.entries(brandLabels).map(([value, label]) => ({ value, label }))];
  const isFiltered = status !== "active" || brand !== "" || q !== "" || attention !== "";
  return <>
    {chips.length > 0 && <nav aria-label="งานที่รอ" className={chipRowClass}>
      <span className="text-sm font-bold">งานที่รอ</span>
      {chips.map(chip => <ChipLink key={chip.key} count={chip.count} isCurrent={attention === chip.key}
        href={salesHref(basePath, { ...query, attention: attention === chip.key ? "" : chip.key, page: 1 })}>{chip.label}</ChipLink>)}
    </nav>}
    <div className={chipRowClass}>
      <nav className={chipRowClass} aria-label="เลือกแบรนด์สำหรับโครงการ">
        {brands.map(({ value, label }) => <ChipLink key={value} isCurrent={brand === value} href={salesHref(basePath, { ...query, brand: value, stage: "", page: 1 })}>{label}</ChipLink>)}
      </nav>
      <CostFilterForm path={basePath} label="ค้นหาโครงการ" className="flex min-w-0 flex-[1_1_320px] flex-wrap items-center gap-2"
        keep={{ brand, attention, stage, ownership: ownership === "all" ? "" : ownership }}>
        <Input className="min-w-48 max-w-80 flex-[1_1_200px] max-[640px]:max-w-none" type="search" name="q" aria-label="ค้นหาชื่อลูกค้าหรือรหัส" placeholder="ค้นหาชื่อลูกค้าหรือรหัส" defaultValue={q} maxLength={100} />
        <NativeSelect aria-label="สถานะ" name="status" wrapperClassName="w-44 max-[640px]:w-full" defaultValue={status}>
          {Object.entries(projectStatusOptions).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </NativeSelect>
      </CostFilterForm>
      {isFiltered && <Link className={buttonVariants({ variant: "ghost" })} href={salesHref(basePath, { brand: "", status: "active", q: "", attention: "", stage: "", ownership })} prefetch={false}>ล้างตัวกรอง</Link>}
    </div>
  </>;
}

export function SaleProjectList({ cases, staffId, query, basePath }: {
  cases: (CaseListRow & { work: Work | null })[]; staffId: string; query: ListQuery; basePath: string;
}) {
  const { brand, status, q, ownership } = query;
  const isFiltered = status !== "active" || brand !== "" || q !== "";
  const visibleCases = groupDashboardProjects(cases, staffId)[ownership];
  const { active, chips, rows: queued } = workQueue(visibleCases.map(sale => ({ ...sale, customer: sale.customer_name })), query.attention);
  const { stage, rows } = filterByStage(queued, brand, query.stage, status);
  const current = { ...query, attention: active, stage };
  return <section className="grid gap-4" id="projects-title" aria-label="รายการโครงการ">
    <nav className={tabLinksClass} aria-label="ผู้รับผิดชอบโครงการ">
      {(Object.keys(projectOwnershipLabels) as ProjectOwnership[]).map(item =>
        <Link href={salesHref(basePath, { ...current, ownership: item })} key={item} prefetch={false} scroll={false} aria-current={item === ownership ? "page" : undefined}>
          {projectOwnershipLabels[item]}
        </Link>)}
    </nav>
    <ProjectFilters query={current} chips={chips} basePath={basePath} />
    <p className={cases.length === 100 ? "m-0 text-sm text-muted-foreground" : "sr-only"} role="status">พบ {rows.length} โครงการ{cases.length === 100 && " จากผลล่าสุด 100 รายการ"}</p>
    {visibleCases.length ? <ProjectTable rows={rows} empty="ไม่พบโครงการในขั้นที่เลือก"
      tabs={<StageTabs rows={queued} brand={brand} stage={stage} status={status} hrefFor={next => salesHref(basePath, { ...current, stage: next })} />} />
      : ownership !== "all"
        ? <p className="text-sm text-muted-foreground">{ownership === "mine" ? "ไม่พบโครงการที่คุณดูแลในรายการนี้" : "ไม่พบโครงการของคนอื่นที่คุณมีสิทธิ์ดูในรายการนี้"}</p>
        : isFiltered ? <section className={panelClass}><h3>ไม่พบรายการตามตัวกรอง</h3><p>{status === "all" ? "ลองเปลี่ยนคำค้นหรือแบรนด์" : "ลองเปลี่ยนคำค้นหรือเลือกสถานะทั้งหมด"}</p></section>
        : <section className={panelClass}><h3>ยังไม่มีรายการที่คุณดูได้</h3><p>เริ่มเปิดงานจาก Lead หรือให้ผู้บริหารตรวจสอบสิทธิ์ของคุณ</p><Link href="/leads" prefetch={false}>ไปที่รายการ Lead</Link></section>}
  </section>;
}
