import { Suspense } from "react";
import { salesBootstrap, salesCaseList } from "@/lib/sales/queries";
import { brandLabels } from "@/lib/sales/models";
import { executiveWork } from "@/lib/sales/executive";
import { AppShell } from "@/app/(backoffice)/walkin/app-shell";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { projectOwnershipLabels, type ProjectOwnership } from "@/app/(backoffice)/dashboard/project-ownership";
import { noticeClass } from "@/components/notice";
import { pageHeaderClass } from "@/components/page-header";
import { ExecutiveDashboard } from "./executive-dashboard";
import { projectStatusOptions, SaleProjectList } from "./project-list";

export const metadata = { title: "โครงการ · Taraville Group", robots: { index: false, follow: false } };
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const one = (value: string | string[] | undefined) => typeof value === "string" ? value : "";
const basePath = "/sales";

export default function ProjectsPage(props: Props) { return <Suspense fallback={<PageSkeleton />}><Workspace {...props} /></Suspense>; }
async function Workspace({ searchParams }: Props) {
  const raw = await searchParams;
  const status = Object.hasOwn(projectStatusOptions, one(raw.status)) ? one(raw.status) : "active";
  const brand = Object.hasOwn(brandLabels, one(raw.brand)) ? one(raw.brand) : "";
  const query = one(raw.q).trim().slice(0, 100);
  const { staff, supabase } = await salesBootstrap();
  const executive = staff.role === "executive";
  const rawOwnership = one(raw.ownership);
  const ownership: ProjectOwnership = !executive && Object.hasOwn(projectOwnershipLabels, rawOwnership)
    ? rawOwnership as ProjectOwnership : "all";
  const rawPage = Number(one(raw.page));
  const page = Number.isSafeInteger(rawPage) && rawPage > 0 ? rawPage : 1;
  const list = { status, brand, q: query, attention: one(raw.attention), stage: one(raw.stage), ownership, page };
  const header = <div className={pageHeaderClass}><div><h1>โครงการ</h1><p>งานขายของบ้านคุณภาพและธาราวิลล์</p></div></div>;

  if (executive) {
    const rows = await executiveWork(supabase, { status, brand, query });
    return <AppShell staff={staff} wide><div className="grid gap-4">
      {header}
      {rows ? <ExecutiveDashboard rows={rows} query={list} basePath={basePath} />
        : <p className={noticeClass} role="status">โหลดรายการโครงการของผู้บริหารไม่ได้ ลองรีเฟรชหน้านี้</p>}
    </div></AppShell>;
  }

  const cases = await salesCaseList({ status, brand, query });
  return <AppShell staff={staff} wide><div className="grid gap-4">
    {header}
    <SaleProjectList cases={cases} staffId={staff.id} query={list} basePath={basePath} />
  </div></AppShell>;
}
