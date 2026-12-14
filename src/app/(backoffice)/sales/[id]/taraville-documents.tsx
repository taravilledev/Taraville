import Link from "next/link";
import type { ReactNode } from "react";
import type { FinancialDetail } from "@/lib/sales/financial-models";
import { isBookingPaid, type Reservation } from "@/lib/sales/reservation-models";
import { formatMoney } from "@/lib/sales/money";
import { formatDate } from "@/lib/sales/date";
import { findTask, taskHref, type Task } from "@/lib/sales/tasks";
import { panelClass } from "@/components/panel";
import { Status } from "@/components/status";
import { cn } from "@/lib/utils";

type Doc = FinancialDetail["documents"][number];
// The stage bar links to these cards by id; the one it points at is outlined (:target).
const cardClass = cn(panelClass, "grid content-start gap-3 scroll-mt-6 target:ring-2 target:ring-primary [&_h2]:m-0 [&_h2]:text-md");

// Newest first: by date, then by number.
const newest = (a: Doc, b: Doc) => b.document_date.localeCompare(a.document_date) || (b.number ?? "").localeCompare(a.number ?? "");

/** One stage's papers: the one in force up front, earlier and cancelled ones folded away. */
function StageCard({ id, title, label, docs, currentId, currentNote = "ฉบับปัจจุบัน", children }: {
  id: string; title: string; label: string; docs: Doc[]; currentId?: string | null; currentNote?: string; children?: ReactNode;
}) {
  const sorted = [...docs].sort(newest);
  const current = sorted.find(doc => doc.id === currentId) ?? (currentId === undefined ? sorted.find(doc => doc.state !== "cancelled") : undefined);
  const earlier = sorted.filter(doc => doc !== current);
  const link = (doc: Doc) => <Link href={`/sales/documents/${doc.id}`} prefetch={false}>{label} {doc.number ?? "ไม่มีเลขที่"} · {formatDate(doc.document_date)}</Link>;
  return <section className={cardClass} id={id} aria-labelledby={`${id}-title`}>
    <h2 id={`${id}-title`}>{title}</h2>
    {current ? <p className="m-0 flex flex-wrap items-center gap-2">{link(current)}<Status tone="success">{currentNote}</Status></p>
      : <p className="m-0 text-sm text-muted-foreground">{earlier.length ? "ยังไม่มีฉบับที่ใช้ได้" : "ยังไม่ได้ทำ"}</p>}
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

/** Taraville papers by stage, in the stage bar's order (summary → reservation contract → sale contract → transfer day). */
export function TaravilleDocuments({ caseId, status, documents, reservation, tasks }: {
  caseId: string; status: string; documents: Doc[]; reservation: Reservation | null | undefined; tasks: Task[];
}) {
  const of = (kind: string) => documents.filter(doc => doc.kind === kind);
  const isLive = status === "draft" || status === "reserved";
  // A new summary makes the reservation contract out of date, so redoing it is offered quietly, with that consequence.
  const canRedoSummary = of("summary").length > 0 && !!findTask(tasks, "booking-summary", undefined);
  const wait = saleContractWait(status, reservation);
  const settlements = of("settlement");
  return <div className="grid gap-4 md:grid-cols-3">
    <StageCard id="summary" title="สรุปการจอง" label="สรุปการจอง" docs={of("summary")} currentId={isLive ? reservation?.summary?.id ?? null : undefined}>
      {canRedoSummary && <p className="m-0 text-sm"><Link href={taskHref(caseId, "booking-summary")} prefetch={false}>แก้สรุปการจอง</Link>
        {reservation?.booking_contract_id && <span className="text-muted-foreground"> · ต้องทำสัญญาจองใหม่หลังแก้</span>}</p>}
    </StageCard>
    <StageCard id="booking" title="สัญญาจอง" label="สัญญาจอง" docs={of("booking")} currentId={status === "reserved" ? reservation?.booking_contract_id ?? null : undefined} />
    <StageCard id="sale-contract" title="สัญญาจะซื้อจะขาย" label="สัญญาจะซื้อจะขาย" docs={of("contract")} currentNote="ลงนามแล้ว">
      {wait && <p className="m-0 text-sm text-muted-foreground">ยังทำไม่ได้: {wait}</p>}
    </StageCard>
    {settlements.length > 0 && <StageCard id="settlement" title="สรุปยอดวันโอน" label="สรุปยอดวันโอน" docs={settlements} />}
  </div>;
}
