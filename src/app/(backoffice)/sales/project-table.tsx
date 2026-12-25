import Link from "next/link";
import type { ReactNode } from "react";
import { daysSince, shortDay } from "@/lib/walkin/lead-list";
import { brandLabels, caseStatusLabels, caseStatusTones, type CaseStatus } from "@/lib/sales/models";
import { projectSteps } from "@/lib/sales/case-progress";
import type { StageTrackStatus } from "@/lib/sales/stage-track";
import { BrandMark } from "@/components/brand-tag";
import { DataRow, DataTable, RowLink } from "@/components/data-table";
import { StageTrack } from "@/components/stage-track";
import { Status } from "@/components/status";
import { TabCount, tabLinksClass } from "@/components/tab-links";

type Brand = keyof typeof brandLabels;
export type ProjectRow = {
  id: string; href: string; code: string; customer: string; brand: Brand; owner: string; updated_at: string | null; status: CaseStatus;
  waiting_since?: string | null;
  // null when the viewer lacks financial.view: the table then shows the case status and no next task.
  track: { steps: string[]; current: number; status: StageTrackStatus } | null;
  action: { title: string; href: string; allowed: boolean } | null;
};

export const pageSize = 30;
const doneLabel = "ปิดโครงการแล้ว";
const closedLabel = "ปิดงาน / ยกเลิก";
const preLabel = "ก่อนทำสัญญา";
// Both brands together: one label per step, because the brands name the same step differently.
const mergedSteps = ["เปิดโครงการ", preLabel, preLabel, "สัญญา", "รับชำระ", "โอนและส่งมอบ"];
// The stage tab a row belongs to; both brands together merge the pre-contract steps (board SalesList).
function stageKey(row: ProjectRow, merged: boolean) {
  // ADR 0076: only an executive close makes a project done; a paid-up BKP case still waits on the last step for that close.
  if (row.status === "completed") return doneLabel;
  if (row.status === "cancelled" || row.track?.status === "cancelled") return closedLabel;
  if (!row.track) return null;
  if (row.track.status === "done") return "รับชำระ";
  return merged ? mergedSteps[row.track.current] : row.track.steps[row.track.current];
}
const isOpen = (row: ProjectRow) => row.status !== "completed" && row.status !== "cancelled";

function stageTabs(brand: string) {
  const steps = brand ? projectSteps(brand as Brand) : [...new Set(mergedSteps)];
  return [...steps, doneLabel, closedLabel];
}

// The first tab: open work by default; once the status filter picked other rows (all, closed, cancelled) it shows them all.
const firstTabRows = (rows: ProjectRow[], status: string) => status === "active" ? rows.filter(isOpen) : rows;

export function filterByStage(rows: ProjectRow[], brand: string, stage: string, status = "active") {
  if (!stageTabs(brand).includes(stage)) return { stage: "", rows: firstTabRows(rows, status) };
  return { stage, rows: rows.filter(row => stageKey(row, !brand) === stage) };
}

// Server-rendered tabs: `hrefFor(stage)` keeps the page's other filters in the link. A closed step with nothing in it has no tab.
export function StageTabs({ rows, brand, stage, hrefFor, status = "active" }: { rows: ProjectRow[]; brand: string; stage: string; hrefFor: (stage: string) => string; status?: string }) {
  const tabs = [{ key: "", label: "ทุกขั้น", count: firstTabRows(rows, status).length },
    ...stageTabs(brand).map(label => ({ key: label, label, count: rows.filter(row => stageKey(row, !brand) === label).length }))
      .filter(tab => tab.count > 0 || tab.key === stage || (tab.key !== doneLabel && tab.key !== closedLabel))];
  return <nav className={tabLinksClass} aria-label="ขั้นของโครงการ">
    {tabs.map(({ key, label, count }) => <Link key={key} href={hrefFor(key)} prefetch={false} scroll={false} aria-current={key === stage ? "page" : undefined}>
      {label}<TabCount>{count}</TabCount></Link>)}
  </nav>;
}

const full = "@max-[768px]/data-table:basis-full";
const label = "hidden text-muted-foreground @max-[768px]/data-table:inline";
const under = "block text-xs text-muted-foreground @max-[768px]/data-table:ms-1 @max-[768px]/data-table:inline";

function Waited({ row }: { row: ProjectRow }) {
  if (row.waiting_since) {
    const days = daysSince(row.waiting_since);
    return <><span className={label}>รอมา </span>{days ? `${days.toLocaleString("th-TH")} วัน` : "วันนี้"}<small className={under}>ตั้งแต่ {shortDay(row.waiting_since)}</small></>;
  }
  return row.updated_at ? <>{shortDay(row.updated_at)}<small className={under}>อัปเดต</small></> : "—";
}

export function ProjectTable({ rows, tabs, empty }: { rows: ProjectRow[]; tabs: ReactNode; empty: string }) {
  return <DataTable label="ตารางโครงการ" tabs={tabs}>
    <thead><tr><th scope="col">ลูกค้า</th><th scope="col">ขั้นปัจจุบัน</th><th scope="col">งานถัดไป</th><th scope="col">ผู้ดูแล</th><th scope="col">รอมา</th></tr></thead>
    <tbody>
      {!rows.length && <tr><td colSpan={5} className={`text-center text-muted-foreground ${full}`}>{empty}</td></tr>}
      {rows.map(row => <DataRow key={row.id}>
        <td className={full}>
          <RowLink href={row.href} className="block font-semibold">{row.customer}</RowLink>
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground" title={brandLabels[row.brand]}><BrandMark brand={row.brand} /><span className="sr-only">{brandLabels[row.brand]}</span>{row.code}</span>
        </td>
        <td>{row.track ? <StageTrack {...row.track} /> : <Status tone={caseStatusTones[row.status]}>{caseStatusLabels[row.status]}</Status>}</td>
        <td className={full}>{row.action?.allowed
          ? <Link className="relative z-1 inline-flex min-h-(--tap-min) items-center font-semibold text-primary underline-offset-4 hover:underline" href={row.action.href} prefetch={false}>{row.action.title}</Link>
          : <span className="text-muted-foreground">{row.action?.title ?? "—"}</span>}</td>
        <td className={full}><span className={label}>ผู้ดูแล </span>{row.owner || "—"}</td>
        <td className={`whitespace-nowrap tabular-nums ${full}`}><Waited row={row} /></td>
      </DataRow>)}
    </tbody>
  </DataTable>;
}
