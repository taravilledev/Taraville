import type { ExecutiveWork } from "@/lib/sales/executive";
import { PageStep } from "@/components/ui/icon-button";
import { ProjectFilters, salesHref, workQueue, type ListQuery } from "./project-list";
import { filterByStage, pageSize, ProjectTable, StageTabs } from "./project-table";

export function ExecutiveDashboard({ rows, query, basePath }: { rows: ExecutiveWork[]; query: ListQuery; basePath: string }) {
  const { brand, status } = query;
  const { active, chips, rows: queued } = workQueue(rows.map(row => ({ id: row.id, code: row.code, customer: row.customer, brand: row.brand,
    owner: row.owner, updated_at: row.updated_at, status: row.status, work: row })), query.attention);
  const { stage, rows: matches } = filterByStage(queued, brand, query.stage, status);
  const pages = Math.max(1, Math.ceil(matches.length / pageSize));
  const page = Math.min(query.page ?? 1, pages);
  const current = { ...query, attention: active, stage };
  const href = (nextPage: number) => salesHref(basePath, { ...current, page: nextPage });
  // /dashboard links to #projects-title with a chip already chosen.
  return <section id="projects-title" aria-label="ติดตามโครงการ" className="grid min-w-0 gap-4">
    <ProjectFilters query={current} chips={chips} basePath={basePath} />
    <p className="sr-only" role="status">{matches.length.toLocaleString("th-TH")} โครงการ</p>
    <ProjectTable rows={matches.slice((page - 1) * pageSize, page * pageSize)} empty="ไม่พบโครงการตามตัวกรอง"
      tabs={<StageTabs rows={queued} brand={brand} stage={stage} status={status} hrefFor={next => salesHref(basePath, { ...current, stage: next })} />} />
    {pages > 1 && <nav aria-label="หน้าตารางโครงการ" className="flex items-center justify-end gap-3">
      {page > 1 && <PageStep to="prev" href={href(page - 1)} />}
      <span>หน้า {page} / {pages}</span>
      {page < pages && <PageStep to="next" href={href(page + 1)} />}
    </nav>}
  </section>;
}
