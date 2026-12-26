import Link from "next/link";
import { Pencil } from "lucide-react";
import type { ReactNode } from "react";
import type { CaseTab } from "@/lib/sales/case-progress";
import { collectionPoints, type PointKey } from "@/lib/sales/collection-points";
import { saleContractWait } from "@/lib/sales/document-steps";
import type { FinancialDetail } from "@/lib/sales/financial-models";
import { formatMoney } from "@/lib/sales/money";
import { formatDate } from "@/lib/sales/date";
import { findTask, taskHref } from "@/lib/sales/tasks";
import { CollectCard } from "./collect-box";
import { DownPlanPanel } from "./down-plan-panel";
import { TaskLink, type SummaryData } from "./task-link";
import { noticeClass } from "@/components/notice";
import { Status, type StatusTone } from "@/components/status";
import { WorkActions, WorkCard, WorkFacts } from "@/components/work-card";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Doc = FinancialDetail["documents"][number];
const actionClass = buttonVariants({ variant: "outline", size: "auto" });
const mutedClass = "text-sm text-muted-foreground";

// Newest first: by date, then by number.
const newest = (a: Doc, b: Doc) => b.document_date.localeCompare(a.document_date) || (b.number ?? "").localeCompare(a.number ?? "");

/** One stage's paper: the one in force up front, earlier and cancelled ones folded away. */
function PaperCard({ title, docs, currentId, currentNote = "ฉบับปัจจุบัน", currentTone = "success", facts = [], actions, children }: {
  title: string; docs: Doc[]; currentId?: string | null; currentNote?: string; currentTone?: StatusTone; facts?: [string, ReactNode][]; actions?: ReactNode; children?: ReactNode;
}) {
  const sorted = [...docs].sort(newest);
  const current = sorted.find(doc => doc.id === currentId) ?? (currentId === undefined ? sorted.find(doc => doc.state !== "cancelled") : undefined);
  const earlier = sorted.filter(doc => doc !== current);
  return <WorkCard title={title} status={current && <Status tone={currentTone}>{currentNote}</Status>}>
    {current ? <WorkFacts rows={[["เลขที่", current.number ?? "ไม่มีเลขที่"], ["วันที่", formatDate(current.document_date)], ...facts]} />
      : <p className={mutedClass}>{earlier.length ? "ยังไม่มีฉบับที่ใช้ได้" : "ยังไม่ได้ทำ"}</p>}
    {children}
    <WorkActions>
      {current && <Link className={actionClass} href={`/sales/documents/${current.id}`} prefetch={false}>เปิด{title}</Link>}{actions}
    </WorkActions>
    {earlier.length > 0 && <details className="text-sm [&>summary]:min-h-(--tap-min) [&>summary]:cursor-pointer [&>summary]:py-2 [&>summary]:text-muted-foreground">
      <summary>ดูฉบับก่อนหน้า ({earlier.length})</summary>
      <ul className="m-0 grid list-none gap-1 p-0">{earlier.map(doc => <li key={doc.id}>
        <Link href={`/sales/documents/${doc.id}`} prefetch={false}>{title} {doc.number ?? "ไม่มีเลขที่"} · {formatDate(doc.document_date)}</Link>{doc.state === "cancelled" ? " · ยกเลิกแล้ว" : " · ฉบับเก่า"}</li>)}</ul>
    </details>}
  </WorkCard>;
}

/** The tab of one Taraville stage: its paper and the money collected there (ADR 0091, 0095). */
export function TaravilleStage({ data, tab }: { data: SummaryData; tab: CaseTab }) {
  const { sale, finance, agreement, reservation, tasks } = data;
  if (!finance || !agreement) return null;
  const { id: caseId, status } = sale;
  const of = (kind: string) => finance.documents.filter(doc => doc.kind === kind);
  const isLive = status === "draft" || status === "reserved";
  const summary = isLive ? reservation?.summary : null;
  const agreed: [string, ReactNode][] = summary ? [["แปลง", summary.plot], ["ราคาสุทธิ", formatMoney(summary.total_cents)]] : [];
  const points = collectionPoints(data);
  const collect = (key: PointKey) => { const point = points.find(item => item.key === key); return point && <CollectCard caseId={caseId} point={point} />; };

  if (tab === "summary") {
    // A new summary makes the reservation contract out of date, so redoing it is offered quietly, with that consequence.
    const canRedo = of("summary").length > 0 && !!findTask(tasks, "booking-summary", undefined);
    return <PaperCard title="สรุปการจอง" docs={of("summary")} currentId={isLive ? summary?.id ?? null : undefined} facts={agreed} actions={canRedo &&
      <Link className={actionClass} href={taskHref(caseId, "booking-summary")} prefetch={false}><Pencil aria-hidden="true" />แก้สรุปการจอง</Link>}>
      {canRedo && reservation?.booking_contract_id && <p className={mutedClass}>ถ้าแก้สรุปการจอง ต้องทำสัญญาจองใหม่</p>}
    </PaperCard>;
  }
  if (tab === "booking") return <>
    {collect("booking")}
    <PaperCard title="สัญญาจอง" docs={of("booking")} currentId={status === "reserved" ? reservation?.booking_contract_id ?? null : undefined} facts={agreed} />
  </>;
  if (tab === "sale-contract") {
    const wait = saleContractWait(status, reservation);
    const changes = agreement.documents.filter(doc => doc.kind === "amendment" || doc.kind === "closeout");
    return <>
      <PaperCard title="สัญญาจะซื้อจะขาย" docs={of("contract")} currentNote="ลงนามแล้ว">
        {wait && <p className={mutedClass}>ยังทำไม่ได้: {wait}</p>}
      </PaperCard>
      {collect("contract")}
      {changes.length > 0 && <WorkCard title="ข้อตกลงแก้ไขและยกเลิก"><WorkActions>{changes.map(doc => <Link key={doc.id} className={actionClass} href={`/sales/documents/${doc.id}`} prefetch={false}>
        {doc.kind === "amendment" ? "เปิดข้อตกลงแก้ไข" : "เปิดเอกสารยกเลิกการจอง"} {doc.number}</Link>)}</WorkActions></WorkCard>}
    </>;
  }
  if (tab === "down") {
    const point = points.find(item => item.key === "down");
    if (!point || !sale.net_price_cents) return status === "cancelled" && agreement.instalments.some(row => row.label.startsWith("เงินดาวน์"))
      ? <WorkCard title="ไม่เก็บงวดดาวน์แล้ว" note="โครงการนี้ยกเลิกแล้ว ใบแจ้งชำระและใบเสร็จของงวดดาวน์เดิมอยู่ในเอกสาร" />
      : <WorkCard title="ยังไม่มีงวดดาวน์" note={isLive ? "งวดดาวน์จะขึ้นหลังเซ็นสัญญาจะซื้อจะขาย" : "รายการนี้ไม่มีงวดดาวน์"}>
      <WorkActions><TaskLink data={data} name="add-down-payment" /></WorkActions></WorkCard>;
    return <DownPlanPanel price={sale.net_price_cents} instalments={agreement.instalments}
      rowAction={id => <TaskLink data={data} name="issue-invoice" row={id} />} invoiceAction={id => <TaskLink data={data} name="cancel-invoice" row={id} />}
      actions={<>{point.receive && <TaskLink data={data} name={point.receive.name} row={point.receive.row}>รับเงินดาวน์</TaskLink>}{point.issue && <TaskLink data={data} name={point.issue.name} row={point.issue.row}>ออกใบแจ้งชำระ</TaskLink>}
        <TaskLink data={data} name="add-down-payment" /><TaskLink data={data} name="merge-down-payments" /><TaskLink data={data} name="restore-down-payments" /></>} />;
  }
  // Once the transfer money is in, the statement has done its work and an old figure on it asks for nothing.
  const mustRecount = !!finance.settlement_outdated && points.some(point => point.key === "transfer" && point.outstanding !== "0");
  const settlements = of("settlement");
  return <>
    {collect("transfer")}
    {settlements.length > 0 && <PaperCard title="สรุปยอดวันโอน" docs={settlements} currentNote={mustRecount ? "ยอดเก่า" : undefined} currentTone={mustRecount ? "waiting" : undefined}>
      {/* The sum is locked once transfer money has been billed or paid. */}
      {mustRecount && <p className={cn(noticeClass, "text-sm")}>มีเงินเข้าหรือแก้ใบเสร็จหลังออกใบนี้ {findTask(tasks, "transfer-amount", undefined) ? "คิดยอดวันโอนใหม่ก่อนส่งให้ลูกค้า" : "ใช้ยอดค้างด้านบนแทนยอดในใบ"}</p>}
    </PaperCard>}
    <WorkCard id="handover" title="วันโอนและส่งมอบ" note={isLive ? "ยังไม่ถึงวันโอน" : undefined}>
      {!isLive && <WorkFacts rows={[["วันโอนกรรมสิทธิ์", sale.transfer_date ? formatDate(sale.transfer_date) : "—"], ["วันส่งมอบบ้าน", sale.handover_date ? formatDate(sale.handover_date) : "—"]]} />}
      <WorkActions><TaskLink data={data} name="record-handover" /><TaskLink data={data} name="complete-case" /></WorkActions>
    </WorkCard>
  </>;
}
