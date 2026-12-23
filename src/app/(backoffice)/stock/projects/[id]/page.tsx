import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStockStaff } from "@/lib/supabase/staff";
import { stockAccess } from "@/lib/stock/access";
import { projectLabel, stockProjects } from "@/lib/stock/projects";
import { stockProjectCost, stockProjectDocuments } from "@/lib/stock/project-cost";
import { signedMoney } from "@/lib/stock/bill-labels";
import { PageSkeleton } from "@/app/(backoffice)/walkin/page-skeleton";
import { AppShell } from "@/app/(backoffice)/walkin/app-shell";
import { ForbiddenNotice } from "@/components/forbidden-notice";
import { pageHeaderClass } from "@/components/page-header";
import { Panel } from "@/components/panel";
import { Status } from "@/components/status";
import { textActionClass } from "@/components/action-link-styles";
import { ReadOnlyNotice } from "../../read-only-notice";
import { CostSection, DocumentsSection } from "./cost-section";
import { CostInfoForm } from "../cost-info-form";
import { AddPlotForm, CancelStockProjectForm, EditProjectForm, InactivePlotRow, PlotRow } from "../project-forms";

export const metadata = { title: "โครงการ · สต็อก · Taraville Group", robots: { index: false, follow: false } };
export default function ProjectPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ plot?: string | string[] }> }) {
  return <Suspense fallback={<PageSkeleton />}><Project params={params} searchParams={searchParams} /></Suspense>;
}

async function Project({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ plot?: string | string[] }> }) {
  const { id } = await params;
  const { plot: plotParam } = await searchParams;
  const { supabase, staff } = await requireStockStaff();
  const isExecutive = staff.role === "executive";
  // The options RPC is the only read path; cancelled Projects reach an Executive only.
  const [projects, access] = await Promise.all([stockProjects(supabase, { includeCancelled: isExecutive }), stockAccess(supabase)]);
  if (!projects || !access) return <AppShell staff={staff}>
    <ForbiddenNotice need="ดูโครงการได้เฉพาะผู้ที่ได้รับสิทธิ์งานสต็อก" ask="ขอให้ผู้บริหารตั้งสิทธิ์ให้" backHref="/stock" backLabel="กลับหน้าสต็อก" />
  </AppShell>;
  const project = projects.find(item => item.id === id);
  if (!project) notFound();
  // Cost needs stock.cost_view, the document table only stock.view. A failed load leaves the section out.
  const [cost, documents] = await Promise.all([
    access.cost_view ? stockProjectCost(supabase, id) : null,
    access.view ? stockProjectDocuments(supabase, id) : null,
  ]);
  const plotCost = (plotId: string) => cost ? signedMoney(cost.plots.find(item => item.plot_id === plotId)?.pre_vat_cents ?? "0") : undefined;
  const isActive = project.status === "active";
  const activePlots = project.plots.filter(plot => plot.is_active);
  const inactivePlots = project.plots.filter(plot => !plot.is_active);
  return <AppShell staff={staff}>
    <Link className={textActionClass} href="/stock/projects" prefetch={false}>← รายการโครงการ</Link>
    <div className={`${pageHeaderClass} mt-2`}>
      <div><h1>{projectLabel(project)}</h1><p>{project.location ?? "ยังไม่ระบุที่ตั้ง"}</p></div>
      {isActive ? <Status tone="success">ใช้งานอยู่</Status> : <Status tone="inactive">ยกเลิกแล้ว</Status>}
    </div>
    {isActive ? <>
      {access.project_maintain ? <>
        <Panel className="mt-6"><h2>ข้อมูลโครงการ</h2><EditProjectForm project={project} /></Panel>
        <Panel className="mt-6"><h2>บริษัทและประเภท</h2><CostInfoForm project={project} /></Panel>
        <Panel className="mt-6">
          <h2>แปลง</h2>
          {activePlots.length === 0 ? <p className="mb-4 text-muted-foreground">ยังไม่มีแปลง</p>
            : <ul className="mb-4 list-none p-0">{activePlots.map(plot => <PlotRow key={plot.id} projectId={project.id} plot={plot} cost={plotCost(plot.id)} />)}</ul>}
          <AddPlotForm projectId={project.id} />
          {inactivePlots.length > 0 && <>
            <h3 className="mt-6">แปลงที่ปิดใช้งาน</h3>
            <ul className="list-none p-0">{inactivePlots.map(plot => <InactivePlotRow key={plot.id} projectId={project.id} plot={plot} />)}</ul>
          </>}
        </Panel>
      </> : <>
        <ReadOnlyNotice grant="stock.project.maintain" />
        <Panel className="mt-6">
          <h2>แปลง</h2>
          {activePlots.length === 0 ? <p className="text-muted-foreground">ยังไม่มีแปลง</p>
            : <ul className="list-none p-0">{activePlots.map(plot => <li key={plot.id} className="border-b py-3 last:border-b-0">{plot.name}{cost && <span className="block text-sm text-muted-foreground">ต้นทุนรวม {plotCost(plot.id)} บาท</span>}</li>)}</ul>}
        </Panel>
      </>}
    </> : <Panel className="mt-6"><p>โครงการนี้ถูกยกเลิกแล้ว แก้ไขข้อมูลหรือแปลงไม่ได้</p></Panel>}
    {cost && <CostSection projectId={project.id} cost={cost} plot={typeof plotParam === "string" ? plotParam : ""} />}
    {documents && <DocumentsSection documents={documents} />}
    {isActive && (isExecutive && project.origin === "stock"
      ? <Panel className="mt-6"><h2>ยกเลิกโครงการ {project.code}</h2><CancelStockProjectForm project={project} /></Panel>
      : isExecutive && <p className="mt-6 text-muted-foreground">โครงการนี้มาจากงานขาย ยกเลิกได้ที่หน้าโครงการของงานขาย</p>)}
  </AppShell>;
}
