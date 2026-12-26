import { Suspense } from "react";
import Link from "next/link";
import { Plus, TriangleAlert } from "lucide-react";
import { requireStockStaff } from "@/lib/supabase/staff";
import { stockAccess } from "@/lib/stock/access";
import { stockProjects } from "@/lib/stock/projects";
import { costProjects } from "@/lib/stock/costs";
import { COST_GROUPS, costGroupLabel } from "@/lib/stock/cost-view";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { AppShell } from "@/app/(backoffice)/walkin/app-shell";
import { ChipLink, chipRowClass } from "@/components/chip-links";
import { Drawer } from "@/components/drawer";
import { ForbiddenNotice } from "@/components/forbidden-notice";
import { Notice } from "@/components/notice";
import { pageHeaderClass } from "@/components/page-header";
import { primaryActionClass, textActionClass } from "@/components/action-link-styles";
import { CostFilterForm } from "../../costs/cost-filter-form";
import { GroupMark } from "../../costs/cost-tabs";
import { ReadOnlyNotice } from "../read-only-notice";
import { SearchBox } from "../search-box";
import { RegisterProjectForm } from "./project-forms";
import { lacksCostInfo } from "./site-rows";
import { SiteTable } from "./site-table";

export const metadata = { title: "ไซต์ก่อสร้าง · Taraville Group", robots: { index: false, follow: false } };
type Params = Promise<{ q?: string | string[]; status?: string | string[] }>;
export default function ProjectsPage({ searchParams }: { searchParams: Params }) {
  return <Suspense fallback={<PageSkeleton />}><Projects searchParams={searchParams} /></Suspense>;
}

async function Projects({ searchParams }: { searchParams: Params }) {
  const { supabase, staff } = await requireStockStaff();
  const { q, status } = await searchParams;
  const search = typeof q === "string" ? q.trim().slice(0, 200) : "";
  const isExecutive = staff.role === "executive";
  const [projects, access] = await Promise.all([stockProjects(supabase, { search, includeCancelled: isExecutive }), stockAccess(supabase)]);
  if (!projects || !access) return <AppShell staff={staff}>
    <ForbiddenNotice need="ดูไซต์ก่อสร้างได้เฉพาะผู้ที่ได้รับสิทธิ์งานสต็อก" ask="ขอให้ผู้บริหารตั้งสิทธิ์ให้" backHref="/dashboard" backLabel="กลับหน้าหลัก" />
  </AppShell>;
  const costs = access.cost_view ? await costProjects(supabase) : null;
  const isCancelled = isExecutive && status === "cancelled";
  const sites = projects.filter(project => (project.status === "cancelled") === isCancelled);
  const active = projects.filter(project => project.status === "active").length;
  const incomplete = projects.filter(lacksCostInfo);
  const href = (cancelled: boolean) => {
    const next = new URLSearchParams();
    if (search) next.set("q", search);
    if (cancelled) next.set("status", "cancelled");
    return `/stock/projects${next.size ? `?${next}` : ""}`;
  };
  return <AppShell staff={staff}>
    <div className={pageHeaderClass}>
      <div><h1>ไซต์ก่อสร้าง</h1><p>งานก่อสร้างแต่ละแห่ง แยกจากโครงการขาย</p></div>
      {access.project_maintain && <Drawer isCentred name="new-site" title="ลงทะเบียนไซต์ใหม่"
        trigger={<button type="button" className={primaryActionClass}><Plus aria-hidden="true" />เพิ่มไซต์</button>}><RegisterProjectForm /></Drawer>}
    </div>
    {incomplete.length > 0 && <Notice className="mt-5 flex flex-wrap items-center gap-3 text-sm">
      <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />
      <p className="m-0 min-w-0 flex-1">{incomplete[0].site_name ?? incomplete[0].code} ยังไม่ได้ระบุบริษัทและประเภท{incomplete.length > 1 && ` และอีก ${incomplete.length - 1} ไซต์`}</p>
      {access.project_maintain && <Link className="font-semibold text-warn-ink underline underline-offset-4" href={`/stock/projects/${incomplete[0].id}#cost-info`} prefetch={false}>ระบุตอนนี้</Link>}
    </Notice>}
    <div className={`${chipRowClass} mt-5`}>
      <ChipLink href={href(false)} isCurrent={!isCancelled} count={active}>ใช้งานอยู่</ChipLink>
      {isExecutive && <ChipLink href={href(true)} isCurrent={isCancelled} count={projects.length - active}>ยกเลิกแล้ว</ChipLink>}
      <CostFilterForm path="/stock/projects" label="ค้นหาไซต์ก่อสร้าง" keep={{ status: isCancelled ? "cancelled" : undefined }} className="min-w-0 max-sm:w-full">
        <SearchBox defaultValue={search} placeholder="ค้นหารหัสหรือชื่อไซต์" />
      </CostFilterForm>
    </div>
    <div className="mt-4">
      {sites.length > 0 ? <SiteTable sites={sites} costs={costs} />
        : <p className="text-muted-foreground">{search ? "ไม่พบไซต์ที่ค้นหา" : isCancelled ? "ไม่มีไซต์ที่ยกเลิก" : "ยังไม่มีไซต์ก่อสร้าง"}</p>}
    </div>
    {costs && sites.length > 0 && <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
      <ul className="m-0 flex list-none flex-wrap gap-x-5 gap-y-1 p-0" aria-label="สีของแต่ละกลุ่ม">{COST_GROUPS.map(group => <li key={group} className="flex gap-2"><GroupMark group={group} />{costGroupLabel[group]}</li>)}<li className="text-muted-foreground">แถบสีรวมยอดที่รอจ่ายด้วย</li></ul>
      <Link className={textActionClass} href="/costs/projects" prefetch={false}>ดูยอดแยกค่าแรงกับค่าวัสดุ</Link>
    </div>}
    {!access.project_maintain && <ReadOnlyNotice grant="stock.project.maintain" />}
  </AppShell>;
}
