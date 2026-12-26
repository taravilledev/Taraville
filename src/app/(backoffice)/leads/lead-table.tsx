import type { ListLead } from "@/lib/walkin/models";
import { budgetOf, listHref, relativeDays, shortDay, stageTab, type LeadFilters } from "@/lib/walkin/lead-list";
import { STAGE_GROUP_TONES, stageGroupLabel, stageGroupOf } from "@/lib/walkin/lead-stage";
import type { ReactNode } from "react";
import { brandLabels } from "@/lib/sales/models";
import { BrandMark } from "@/components/brand-tag";
import { DataRow, DataTable, RowLink, SortHeader } from "@/components/data-table";
import { Status } from "@/components/status";
import { Badge } from "@/components/ui/badge";

const full = "@max-[768px]/data-table:basis-full";
const label = "hidden text-muted-foreground @max-[768px]/data-table:inline";

type Props = { leads: ListLead[]; workTags: Map<string, string>; ownerName: Map<string, string>; filters: LeadFilters; tabs: ReactNode; empty: ReactNode };

export function LeadTable({ leads, workTags, ownerName, filters, tabs, empty }: Props) {
  // A tab that holds one stage needs no stage column, and an open Lead has no project yet.
  const tab = stageTab(filters);
  const hasStage = tab === "all", hasWork = tab !== "open";
  return <DataTable label="รายการ Lead" tabs={tabs}>
    <thead><tr>
      <th scope="col">ชื่อ</th><th scope="col">แบรนด์</th>{hasStage && <th scope="col">ขั้น</th>}{hasWork && <th scope="col">โครงการ</th>}<th scope="col">งบ / ค่างวด</th><th scope="col">ผู้ดูแล</th>
      <SortHeader direction={filters.dir} href={listHref(filters, { dir: filters.dir === "desc" ? "asc" : "desc", page: undefined })}>ลงทะเบียน</SortHeader>
    </tr></thead>
    <tbody>
      {!leads.length && <tr><td colSpan={5 + Number(hasStage) + Number(hasWork)} className={full}>{empty}</td></tr>}
      {leads.map(lead => {
        const name = [lead.name_title, lead.first_name, lead.last_name].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
        const workTag = workTags.get(lead.id);
        return <DataRow key={lead.id}>
          <td className={full}>
            <RowLink className="block font-semibold" href={`/leads/${lead.id}`}>{name}</RowLink>
            <span className="text-xs text-muted-foreground tabular-nums">{lead.phone}</span>
            {lead.privacy_mode === "synthetic" && <Badge variant="secondary" className="ml-2 rounded-sm px-2 py-0 font-semibold text-muted-foreground">ข้อมูลสมมติ</Badge>}
          </td>
          <td><span className="inline-flex items-center gap-1.5 whitespace-nowrap"><BrandMark brand={lead.brand} />{brandLabels[lead.brand]}</span></td>
          {hasStage && <td><Status tone={STAGE_GROUP_TONES[stageGroupOf(lead.stage)]}>{stageGroupLabel(lead.stage)}</Status></td>}
          {hasWork && <td className={workTag ? undefined : "@max-[768px]/data-table:hidden"}>{workTag ? <Status tone="progress">{workTag}</Status> : <span className="text-muted-foreground">—</span>}</td>}
          <td className={`whitespace-nowrap ${full}`}><span className={label}>งบ / ค่างวด </span>{budgetOf(lead)}</td>
          <td className={`whitespace-nowrap ${full}`}><span className={label}>ผู้ดูแล </span>{ownerName.get(lead.owner_id) ?? "ผู้ดูแลเดิม"}</td>
          <td className={`whitespace-nowrap tabular-nums ${full}`}>
            <span className={label}>ลงทะเบียน </span>{relativeDays(lead.created_at)}
            <time className="block text-xs text-muted-foreground @max-[768px]/data-table:ms-1 @max-[768px]/data-table:inline" dateTime={lead.created_at}>{shortDay(lead.created_at)}</time>
          </td>
        </DataRow>;
      })}
    </tbody>
  </DataTable>;
}
