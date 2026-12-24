import Link from "next/link";
import { CalendarDays, Pencil } from "lucide-react";
import type { ReactNode } from "react";
import type { FinancialDetail } from "@/lib/sales/financial-models";
import { isBookingPaid, type Reservation } from "@/lib/sales/reservation-models";
import { formatMoney } from "@/lib/sales/money";
import { formatDate } from "@/lib/sales/date";
import { findTask, taskHref, type Task } from "@/lib/sales/tasks";
import type { CollectionPoint, PointKey } from "@/lib/sales/collection-points";
import { CollectBox } from "./collect-box";
import { panelClass } from "@/components/panel";
import { noticeClass } from "@/components/notice";
import { Status, type StatusTone } from "@/components/status";
import { OpenLink } from "@/components/open-link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Doc = FinancialDetail["documents"][number];
// The stage bar links to these cards by id; the one it points at is outlined (:target).
const cardClass = cn(panelClass, "grid grid-cols-[minmax(0,1fr)] content-start gap-3 scroll-mt-6 target:ring-2 target:ring-primary [&_h2]:m-0 [&_h2]:text-md");

const actionClass = buttonVariants({ variant: "outline", size: "auto" });

// Newest first: by date, then by number.
const newest = (a: Doc, b: Doc) => b.document_date.localeCompare(a.document_date) || (b.number ?? "").localeCompare(a.number ?? "");

/** One stage's papers: the one in force up front, earlier and cancelled ones folded away. */
function StageCard({ id, title, label, docs, currentId, currentNote = "ฉบับปัจจุบัน", currentTone = "success", children }: {
  id: string; title: string; label: string; docs?: Doc[]; currentId?: string | null; currentNote?: string; currentTone?: StatusTone; children?: ReactNode;
}) {
  const sorted = [...docs ?? []].sort(newest);
  const current = sorted.find(doc => doc.id === currentId) ?? (currentId === undefined ? sorted.find(doc => doc.state !== "cancelled") : undefined);
  const earlier = sorted.filter(doc => doc !== current);
  const link = (doc: Doc) => <Link href={`/sales/documents/${doc.id}`} prefetch={false}>{label} {doc.number ?? "ไม่มีเลขที่"} · {formatDate(doc.document_date)}</Link>;
  return <section className={cardClass} id={id} aria-labelledby={`${id}-title`}>
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 id={`${id}-title`}>{title}</h2>{current && <Status tone={currentTone}>{currentNote}</Status>}</div>
    {current ? <OpenLink href={`/sales/documents/${current.id}`} title={`เปิด${label}`}
      detail={<><span>{current.number ?? "ไม่มีเลขที่"}</span><span>{formatDate(current.document_date)}</span></>} />
      : docs && <p className="m-0 text-sm text-muted-foreground">{earlier.length ? "ยังไม่มีฉบับที่ใช้ได้" : "ยังไม่ได้ทำ"}</p>}
    {children}
    {earlier.length > 0 && <details className="text-sm [&>summary]:min-h-(--tap-min) [&>summary]:cursor-pointer [&>summary]:py-2 [&>summary]:text-muted-foreground">
      <summary>ดูฉบับก่อนหน้า ({earlier.length})</summary>
      <ul className="m-0 grid list-none gap-1 p-0">{earlier.map(doc => <li key={doc.id}>{link(doc)}
        {doc.state === "cancelled" ? " · ยกเลิกแล้ว" : " · ฉบับเก่า"}</li>)}</ul>
    </details>}
  </section>;
}

// Why a reserved case cannot have its sale contract yet.
function saleContractWait(status: string, reservation: Reservation | null | undefined) {
  if (status !== "reserved" || !reservation) return null;
  if (!reservation.booking_contract_id) return "ต้องมีสัญญาจองที่ตรงกับแปลงและราคาปัจจุบันก่อน";
  if (isBookingPaid(reservation)) return null;
  return `ต้องรับเงินจองให้ครบก่อน รับแล้ว ${formatMoney(reservation.booking_received_cents)} จาก ${formatMoney(reservation.summary?.booking_cents ?? "0")} บาท`;
}

/** Taraville stages 2 to 6, in the stage bar's order: each card holds its papers and the money collected there (ADR 0091). */
export function TaravilleDocuments({ caseId, status, documents, reservation, tasks, points, handover, isSettlementOutdated }: {
  caseId: string; status: string; documents: Doc[]; reservation: Reservation | null | undefined; tasks: Task[]; points: CollectionPoint[];
  handover: { transferDate: string | null | undefined; handoverDate: string | null | undefined }; isSettlementOutdated: boolean;
}) {
  const of = (kind: string) => documents.filter(doc => doc.kind === kind);
  const isLive = status === "draft" || status === "reserved";
  // A new summary makes the reservation contract out of date, so redoing it is offered quietly, with that consequence.
  const canRedoSummary = of("summary").length > 0 && !!findTask(tasks, "booking-summary", undefined);
  // Once the transfer money is in, the statement has done its work and an old figure on it asks for nothing.
  const mustRecount = isSettlementOutdated && points.some(point => point.key === "transfer" && point.outstanding !== "0");
  // The sum is locked once transfer money has been billed or paid.
  const canRecount = !!findTask(tasks, "transfer-amount", undefined);
  const wait = saleContractWait(status, reservation);
  const canHandover = findTask(tasks, "record-handover", undefined);
  const collect = (key: PointKey) => { const point = points.find(item => item.key === key); return point && <CollectBox caseId={caseId} point={point} />; };
  return <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
    <StageCard id="summary" title="สรุปการจอง" label="สรุปการจอง" docs={of("summary")} currentId={isLive ? reservation?.summary?.id ?? null : undefined}>
      {canRedoSummary && <div className="grid justify-items-start gap-2"><Link className={actionClass} href={taskHref(caseId, "booking-summary")} prefetch={false}><Pencil aria-hidden="true" />แก้สรุปการจอง</Link>
        {reservation?.booking_contract_id && <p className="m-0 text-sm text-muted-foreground">ต้องทำสัญญาจองใหม่หลังแก้</p>}</div>}
    </StageCard>
    <StageCard id="booking" title="สัญญาจอง" label="สัญญาจอง" docs={of("booking")} currentId={status === "reserved" ? reservation?.booking_contract_id ?? null : undefined}>{collect("booking")}</StageCard>
    <StageCard id="sale-contract" title="สัญญาจะซื้อจะขาย" label="สัญญาจะซื้อจะขาย" docs={of("contract")} currentNote="ลงนามแล้ว">
      {wait && <p className="m-0 text-sm text-muted-foreground">ยังทำไม่ได้: {wait}</p>}
      {collect("contract")}
    </StageCard>
    <StageCard id="down-payments" title="ผ่อนดาวน์" label="">
      {collect("down") ?? <p className="m-0 text-sm text-muted-foreground">{isLive ? "งวดดาวน์จะขึ้นหลังเซ็นสัญญาจะซื้อจะขาย" : "รายการนี้ไม่มีงวดดาวน์"}</p>}
      {points.some(point => point.key === "down") && <OpenLink href={`/sales/${caseId}?tab=money#down-plan`} title="ดูแผนดาวน์ทุกงวด" icon={CalendarDays} />}
    </StageCard>
    <StageCard id="transfer" title="โอนและส่งมอบ" label="สรุปยอดวันโอน" docs={of("settlement")}
      currentNote={mustRecount ? "ยอดเก่า" : undefined} currentTone={mustRecount ? "waiting" : undefined}>
      {mustRecount && <p className={cn(noticeClass, "m-0 text-sm")}>มีเงินเข้าหรือแก้ใบเสร็จหลังออกใบนี้ {canRecount ? "คิดยอดวันโอนใหม่ก่อนส่งให้ลูกค้า" : "ใช้ยอดค้างด้านล่างแทนยอดในใบ"}</p>}
      {collect("transfer")}
      {(handover.transferDate || handover.handoverDate) && <p className="m-0 text-sm">โอนกรรมสิทธิ์ {handover.transferDate ? formatDate(handover.transferDate) : "—"} · ส่งมอบบ้าน {handover.handoverDate ? formatDate(handover.handoverDate) : "—"}</p>}
      {canHandover && <Link className={cn(actionClass, "justify-self-start")} href={taskHref(caseId, "record-handover")} prefetch={false}>{canHandover.label}</Link>}
    </StageCard>
  </div>;
}
