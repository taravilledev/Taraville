import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { salesCaseList, salesWorkQueue } from "@/lib/sales/queries";
import { brandLabels } from "@/lib/sales/models";
import { homeLabel } from "@/lib/nav";
import { requireStaff } from "@/lib/supabase/staff";
import { openLeadCount } from "@/lib/walkin/queries";
import { AppShell } from "@/app/(backoffice)/walkin/app-shell";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { executiveWork } from "@/lib/sales/executive";
import { dashboardOverview } from "@/lib/sales/dashboard-data";
import { stockBills } from "@/lib/stock/bills";
import { costList } from "@/lib/stock/costs";
import { stockWorkQueue } from "@/lib/stock/work-queue";
import { webEnquiries } from "@/lib/walkin/enquiry-queries";
import { DashboardOverview } from "./overview";
import { taskGroups } from "./task-rows";
import { SaleHome } from "./sale-home";
import { queueFilterOf } from "./queue-filters";
import { groupDashboardProjects } from "./project-ownership";
import { ChipLink, chipRowClass } from "@/components/chip-links";
import { pageHeaderClass } from "@/components/page-header";
import { noticeClass } from "@/components/notice";

export async function generateMetadata() {
  const { staff } = await requireStaff();
  return { title: `${homeLabel[staff.role]} · Taraville Group`, robots: { index: false, follow: false } };
}
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const one = (value: string | string[] | undefined) => typeof value === "string" ? value : "";
const LIST_PARAMS = ["attention", "status", "q", "ownership", "page"];
const thaiDate = (date: Date) => date.toLocaleDateString("th-TH", { timeZone: "Asia/Bangkok", weekday: "long", day: "numeric", month: "long", year: "numeric" });

export default function DashboardPage(props: Props) { return <Suspense fallback={<PageSkeleton />}><Home {...props} /></Suspense>; }
async function Home({ searchParams }: Props) {
  const raw = await searchParams;
  // The project list moved to /sales; old /dashboard?attention=… (and other list filter) links still open that list.
  if (LIST_PARAMS.some(key => one(raw[key]))) {
    const params = new URLSearchParams(Object.entries(raw).flatMap(([key, value]) => typeof value === "string" ? [[key, value]] : []));
    redirect(`/sales?${params}`);
  }
  const session = await requireStaff();
  const { staff, supabase } = session;
  if (staff.role === "executive") {
    const requested = one(raw.brand);
    const brand = Object.hasOwn(brandLabels, requested) ? requested : "";
    const brands = [{ value: "", label: "ทั้งสองแบรนด์" }, ...Object.entries(brandLabels).map(([value, label]) => ({ value, label }))];
    // Construction is BKP only: nothing of it is read for the ธาราวิลล์ choice. A failed read is null and hides its own line.
    const hasStock = brand !== "TARAVILLE";
    const [work, overview, queue, enquiries, costs, bills, goods] = await Promise.all([
      executiveWork(supabase, { status: "active", brand, query: "" }),
      dashboardOverview(supabase, brand),
      salesWorkQueue(),
      webEnquiries(session, false).then(list => list.items, () => null),
      // shortcut: the count is always right, the oldest is found among the newest 1,000 waiting costs and 500 bills; read by age if either grows past that
      hasStock ? costList(supabase, { status: "unpaid" }, 1000).catch(() => null) : undefined,
      hasStock ? stockBills(supabase).then(list => list?.bills ?? null, () => null) : undefined,
      hasStock ? stockWorkQueue(supabase) : undefined,
    ]);
    const missing = Object.entries({ "เรื่องจากเว็บไซต์": enquiries, "ค่าใช้จ่ายรอจ่าย": costs, "บิลซื้อที่ยังเป็นร่าง": bills, "ของค้างในคลัง": goods })
      .flatMap(([label, read]) => read === null ? [label] : []);
    return <AppShell staff={staff} wide><div className="grid gap-5">
      <div className={pageHeaderClass}><div><h1>ภาพรวม</h1><p>{thaiDate(new Date())}</p></div></div>
      {overview && work ? <>
        <nav className={chipRowClass} aria-label="เลือกแบรนด์">
          {brands.map(({ value, label }) => <ChipLink key={value} href={value ? `/dashboard?brand=${value}` : "/dashboard"} isCurrent={value === brand}>{label}</ChipLink>)}
        </nav>
        {missing.length > 0 && <p className={noticeClass} role="alert">โหลดไม่ครบ ยังขาด {missing.join(", ")} ลองรีเฟรชหน้านี้</p>}
        <DashboardOverview data={overview} groups={taskGroups(brand, { work, overview, queue, enquiries, costs, bills, goods })} brand={brand} />
      </> : <p className={`${noticeClass} flex flex-wrap items-center justify-between gap-3`} role="alert">
        <span>โหลดภาพรวมไม่ได้ ลองรีเฟรชหน้านี้ รายการโครงการยังเปิดได้ที่เมนูโครงการ</span>
        <Link className="font-semibold underline underline-offset-4" href="/sales" prefetch={false}>ไปที่โครงการ</Link></p>}
    </div></AppShell>;
  }
  const [cases, queue, openLeads] = await Promise.all([
    salesCaseList({ status: "active", brand: "", query: "" }), salesWorkQueue(), openLeadCount(supabase, staff.id),
  ]);
  const mine = groupDashboardProjects(cases, staff.id).mine.slice(0, 5);
  return <AppShell staff={staff} wide><div className="grid gap-5">
    <div className={pageHeaderClass}><div><h1>สวัสดี {staff.full_name}</h1><p>{thaiDate(new Date())}</p></div></div>
    <SaleHome queue={queue} openLeads={openLeads} mine={mine} filter={queueFilterOf(one(raw.kind))} />
  </div></AppShell>;
}
