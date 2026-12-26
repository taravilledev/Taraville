import { formErrorClass } from "@/components/form-feedback";
import Link from "next/link";
import type { ReactNode } from "react";
import { caseStatusLabels, caseStatusTones } from "@/lib/sales/models";
import { formatMoney } from "@/lib/sales/money";
import type { LeadCaseDetail } from "@/lib/sales/lead-work";
import { waitedFor } from "@/lib/walkin/lead-list";
import type { WorkRow } from "@/lib/walkin/lead-page";
import { StageTrack } from "@/components/stage-track";
import { formatDate } from "@/app/(backoffice)/walkin/privacy-controls";
import { secondaryActionClass } from "@/components/action-link-styles";
import { noticeClass } from "@/components/notice";
import { Status, type StatusTone } from "@/components/status";
import { cn } from "@/lib/utils";
import { detailCardClass, SectionTitle } from "./section-title";

// emptyAction: the way to open a first project, shown inside the empty card.
type Props = { rows: WorkRow[] | null; names: Map<string, string>; isClosed: boolean; action?: ReactNode; emptyAction?: ReactNode };

const under = "text-sm text-muted-foreground";

// Late money is named before money that is only due, and nothing is said when none is.
function Owed({ due, overdue }: Pick<LeadCaseDetail, "due" | "overdue">) {
  if (overdue !== "0") return <span className="text-sm font-semibold text-danger-ink">ค้างชำระ {formatMoney(overdue)} บาท เกินกำหนด</span>;
  return due === "0" ? null : <span className="text-sm">ค้างชำระ {formatMoney(due)} บาท</span>;
}

function WorkCard({ code, status, tone, saleCode, detail, href, children }: {
  code: string; status: string; tone: StatusTone; saleCode?: string; detail?: LeadCaseDetail | null; href?: string; children?: ReactNode;
}) {
  const content = <>
    <div className="flex flex-wrap gap-x-6 gap-y-3 [&>span]:grid [&>span]:min-w-0 [&>span]:flex-[1_1_10rem] [&>span]:content-start [&>span]:justify-items-start [&>span]:gap-1">
      <span><strong className={cn("text-md font-semibold", href && "text-primary")}>{code}</strong>
        {saleCode && <span className={under}>{saleCode}</span>}
        {detail?.home && <span className="text-sm">{detail.home}</span>}
        <Status tone={tone}>{status}</Status></span>
      {detail?.progress && <span><StageTrack steps={detail.progress.steps} current={detail.progress.current} status={detail.progress.complete ? "done" : "active"} /></span>}
      {detail && (detail.nextStep || detail.due !== "0") && <span>
        {detail.nextStep && <><span className="text-xs text-muted-foreground">งานถัดไป</span><strong className="text-sm font-semibold">{detail.nextStep}</strong></>}
        {detail.waitingSince && <span className="text-xs text-muted-foreground">{waitedFor(detail.waitingSince)}</span>}
        <Owed {...detail} /></span>}
    </div>
    {children}
  </>;
  const cardClass = cn(detailCardClass, "grid gap-3 p-4 text-foreground no-underline wrap-anywhere [&_p]:m-0");
  return href ? <Link href={href} prefetch={false} className={cn(cardClass, "hover:border-primary hover:bg-accent active:border-primary active:bg-accent")} aria-label={`เปิดโครงการ ${code}`}>{content}</Link>
    : <div className={cardClass}>{content}</div>;
}

/** Customer Work of a Lead: live Projects (BKP) or sales (Taraville) as cards, finished ones folded below. */
export function CustomerWork({ rows, names, isClosed, action, emptyAction }: Props) {
  if (!rows) return <section><SectionTitle title="โครงการ" /><p className={formErrorClass} role="alert">โหลดโครงการไม่ได้ ลองรีเฟรชหน้านี้</p></section>;
  const card = ({ item, project, href, isFinished, isHalfOpen, code }: WorkRow) => {
    const isCancelled = project?.status === "cancelled";
    return <li key={project?.id ?? code} className="min-w-0 data-[dim=true]:opacity-65" data-dim={isFinished}>
      <WorkCard code={code} status={isCancelled ? "ยกเลิก" : item ? caseStatusLabels[item.status] : "รอกรอกข้อมูล"}
        tone={isCancelled ? "inactive" : item ? caseStatusTones[item.status] : "waiting"} saleCode={item && item.code !== code ? item.code : undefined} detail={item?.detail} href={isHalfOpen ? undefined : href}>
        {project && !isCancelled && item?.status === "cancelled" && <p className={under}>โครงการนี้ถูกยกเลิกแล้ว เริ่มดำเนินการซ้ำไม่ได้ หากต้องทำงานต่อให้เปิดโครงการใหม่</p>}
        {project && isCancelled && <p className={under}>{project.cancel_reason} · โดย {(project.cancelled_by && names.get(project.cancelled_by)) || "ผู้บริหาร"}
          {project.cancelled_at ? ` · ${formatDate(project.cancelled_at)}` : ""}</p>}
        {isHalfOpen && <p className={cn(noticeClass, "p-3 text-sm")}>เปิดโครงการแล้ว แต่ยังไม่ได้บันทึกข้อมูลโครงการ{href ? " ลองเปิดอีกครั้งเพื่อทำต่อ" : " เจ้าของรายการหรือผู้บริหารเปิดต่อได้"}</p>}
        {isHalfOpen && href && <Link href={href} prefetch={false} className={cn(secondaryActionClass, "justify-self-start")}>ลองเปิดโครงการอีกครั้ง</Link>}
      </WorkCard>
    </li>;
  };
  const live = rows.filter(row => !row.isFinished), finished = rows.filter(row => row.isFinished);
  const listClass = "m-0 grid list-none gap-3 p-0";
  return <section>
    <SectionTitle title="โครงการ">{action}</SectionTitle>
    {!rows.length && <div className={cn(detailCardClass, "flex flex-wrap items-center justify-between gap-3 px-4 py-5")}>
      <p className="m-0"><strong className="block font-semibold">ยังไม่มีโครงการ</strong>
        {(isClosed || emptyAction) && <span className={under}>{isClosed ? "Lead นี้ปิดอยู่ เปิด Lead อีกครั้งก่อนจึงจะเปิดโครงการได้" : "เปิดโครงการเพื่อเริ่มงานขายของลูกค้ารายนี้"}</span>}</p>
      {!isClosed && emptyAction}
    </div>}
    {live.length > 0 && <ul className={listClass}>{live.map(card)}</ul>}
    {finished.length > 0 && <details className="mt-3 [&>summary]:min-h-(--tap-min) [&>summary]:cursor-pointer [&>summary]:py-2 [&>summary]:text-sm [&>summary]:font-semibold"><summary>โครงการที่จบแล้ว ({finished.length})</summary>
      <ul className={cn(listClass, "mt-2")}>{finished.map(card)}</ul></details>}
  </section>;
}
