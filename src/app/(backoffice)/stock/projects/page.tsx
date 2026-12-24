import { Suspense } from "react";
import { requireStockStaff } from "@/lib/supabase/staff";
import { stockAccess } from "@/lib/stock/access";
import { stockProjects } from "@/lib/stock/projects";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { AppShell } from "@/app/(backoffice)/walkin/app-shell";
import { DataRow, DataTable, RowLink } from "@/components/data-table";
import { ForbiddenNotice } from "@/components/forbidden-notice";
import { pageHeaderClass } from "@/components/page-header";
import { Panel } from "@/components/panel";
import { Status } from "@/components/status";
import { Input } from "@/components/ui/input";
import { ReadOnlyNotice } from "../read-only-notice";
import { RegisterProjectForm } from "./project-forms";
import { SearchButton } from "@/components/ui/icon-button";

export const metadata = { title: "ไซต์ก่อสร้าง · Taraville Group", robots: { index: false, follow: false } };
export default function ProjectsPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  return <Suspense fallback={<PageSkeleton />}><Projects searchParams={searchParams} /></Suspense>;
}

async function Projects({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const { supabase, staff } = await requireStockStaff();
  const { q } = await searchParams;
  const search = typeof q === "string" ? q.trim().slice(0, 200) : "";
  const [projects, access] = await Promise.all([stockProjects(supabase, { search, includeCancelled: staff.role === "executive" }), stockAccess(supabase)]);
  if (!projects || !access) return <AppShell staff={staff}>
    <ForbiddenNotice need="ดูไซต์ก่อสร้างได้เฉพาะผู้ที่ได้รับสิทธิ์งานสต็อก" ask="ขอให้ผู้บริหารตั้งสิทธิ์ให้" backHref="/dashboard" backLabel="กลับหน้าหลัก" />
  </AppShell>;
  return <AppShell staff={staff}>
    <div className={pageHeaderClass}><div><h1>ไซต์ก่อสร้าง</h1><p>งานก่อสร้างแต่ละแห่ง แยกจากโครงการขาย</p></div></div>
    <form className="mt-6 flex gap-2" role="search" action="/stock/projects">
      <Input name="q" defaultValue={search} maxLength={200} placeholder="ค้นหารหัสหรือชื่อไซต์" aria-label="ค้นหาไซต์ก่อสร้าง" />
      <SearchButton />
    </form>
    <div className="mt-4">
      <DataTable label="ตารางไซต์ก่อสร้าง">
        <thead><tr><th scope="col">รหัส</th><th scope="col">ชื่อไซต์</th><th scope="col">ที่ตั้ง</th><th scope="col">ที่มา</th><th scope="col">แปลง</th><th scope="col">สถานะ</th></tr></thead>
        <tbody>
          {projects.map(project => <DataRow key={project.id}>
            <td><RowLink href={`/stock/projects/${project.id}`}>{project.code}</RowLink></td>
            <td>{project.site_name ?? <span className="text-muted-foreground">ยังไม่ตั้งชื่อ</span>}</td>
            <td>{project.location}</td>
            <td>{project.origin === "lead" ? "งานขาย" : "สต็อก"}</td>
            <td>{project.plots.filter(plot => plot.is_active).length}</td>
            <td>{project.status === "active" ? <Status tone="success">ใช้งานอยู่</Status> : <Status tone="inactive">ยกเลิกแล้ว</Status>}</td>
          </DataRow>)}
        </tbody>
      </DataTable>
      {projects.length === 0 && <p className="mt-4 text-muted-foreground">{search ? "ไม่พบไซต์ที่ค้นหา" : "ยังไม่มีไซต์ก่อสร้าง"}</p>}
    </div>
    {access.project_maintain
      ? <Panel className="mt-6"><h2>ลงทะเบียนไซต์ใหม่</h2><RegisterProjectForm /></Panel>
      : <ReadOnlyNotice grant="stock.project.maintain" />}
  </AppShell>;
}
