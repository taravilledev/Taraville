import { Suspense } from "react";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/supabase/staff";
import { bangkokToday } from "@/lib/stock/payment-input";
import { reportPeriod } from "@/lib/reports/model";
import { AppShell } from "@/app/(backoffice)/walkin/app-shell";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { loadCompany } from "./company-query";
import { MonthChart } from "./month-chart";
import { PeriodBar } from "./period-bar";
import { ReportGuide } from "./report-guide";
import { OutputLinks, ReportHeader } from "./report-header";
import { CostSection, MoneySection, PaperSection, SalesSection } from "./report-tables";

export const metadata = { title: "รายงาน · Taraville Group", robots: { index: false, follow: false } };
type Search = Promise<Record<string, string | string[] | undefined>>;
export default function CompanyReportPage({ searchParams }: { searchParams: Search }) {
  return <Suspense fallback={<PageSkeleton />}><Report searchParams={searchParams} /></Suspense>;
}

async function Report({ searchParams }: { searchParams: Search }) {
  const { supabase, staff } = await requireStaff();
  if (staff.role !== "executive") notFound();
  const today = bangkokToday();
  const period = reportPeriod(await searchParams, today);
  const report = await loadCompany(supabase, period);
  // The cost page knows a year and a month; for a quarter or chosen days it opens on the year.
  const costs = new URLSearchParams({ year: period.to.slice(0, 4), ...(period.mode === "month" && { month: String(Number(period.to.slice(5, 7))) }) });
  return <AppShell staff={staff} wide><div className="grid gap-6">
    <ReportHeader current="/reports" note={<p>ตัวเลขของทั้งบริษัทในช่วงที่เลือก หน่วยบาท</p>}>
      <ReportGuide /><OutputLinks csvHref={`/reports/export?${period.query}`} printHref={`/reports/print?${period.query}`} />
    </ReportHeader>
    <PeriodBar period={period} today={today} />
    <MoneySection report={report} period={period}><MonthChart months={report.months} period={period} today={today} /></MoneySection>
    <PaperSection report={report} period={period} />
    <SalesSection report={report} period={period} />
    <CostSection report={report} period={period} costHref={`/costs?${costs}`} />
  </div></AppShell>;
}
