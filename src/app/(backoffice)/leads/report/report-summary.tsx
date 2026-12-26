import { STAGE_GROUPS, STAGE_GROUP_LABELS, type StageGroup } from "@/lib/walkin/lead-stage";
import { foldStageGroups, rankOwners, REPORT_BRAND_LABELS, type MonthlyReport } from "@/lib/walkin/monthly-report";
import { CountRow, ReportBox, TeamTag } from "./report-box";
import { OwnerBox } from "./owner-box";

type Brand = keyof typeof REPORT_BRAND_LABELS;

const stageFill: Record<StageGroup, string> = { open: "bg-warn-ink", project: "bg-success", closed: "bg-muted-foreground" };

// Sale: no owner column (it would only repeat the table count).
export function ReportSummary({ summary, isSale, brand }: { summary: MonthlyReport["summary"]; isSale: boolean; brand?: Brand }) {
  const stages = foldStageGroups(summary.by_stage);
  const brands = brand ? [brand] : (Object.keys(REPORT_BRAND_LABELS) as Brand[]);
  return <section aria-label="สรุป" className="@container/summary">
    <div className={`grid gap-x-10 gap-y-5 rounded-lg border bg-card p-5 @min-[520px]/summary:grid-cols-2 ${isSale ? "@min-[860px]/summary:grid-cols-3" : "@min-[860px]/summary:grid-cols-4"}`}>
      <div className={`min-w-0 ${isSale ? "@min-[520px]/summary:col-span-2 @min-[860px]/summary:col-span-1" : ""}`}>
        <h2 className="m-0 flex items-center gap-2 text-sm font-bold text-muted-foreground">Lead ใหม่เดือนนี้{isSale && <TeamTag />}</h2>
        <p className="m-0 text-[2.75rem]/[1.3] font-bold tabular-nums">{summary.total.toLocaleString("th-TH")}</p>
        <p className="m-0 text-sm">เปิดโครงการแล้ว {summary.project_opened.toLocaleString("th-TH")} ราย ปิดไป {summary.closed.toLocaleString("th-TH")} ราย</p>
      </div>
      <ReportBox title="ขั้น" isTeam={isSale}>
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {STAGE_GROUPS.map(group => <CountRow key={group} label={STAGE_GROUP_LABELS[group]} count={stages[group]} total={summary.total} fill={stageFill[group]} />)}
        </ul>
      </ReportBox>
      <ReportBox title="แบรนด์" isTeam={isSale}>
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {brands.map(key => <CountRow key={key} label={REPORT_BRAND_LABELS[key]} count={summary.by_brand[key] ?? 0} total={summary.total} />)}
        </ul>
      </ReportBox>
      {!isSale && <OwnerBox owners={rankOwners(summary.by_owner)} total={summary.total} />}
    </div>
  </section>;
}
