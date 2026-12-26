import Link from "next/link";
import { collectionPoints, isPointRow } from "@/lib/sales/collection-points";
import type { FinancialDetail } from "@/lib/sales/financial-models";
import { formatDate } from "@/lib/sales/date";
import { refundStates } from "@/lib/sales/models";
import { formatMoney } from "@/lib/sales/money";
import { findTask } from "@/lib/sales/tasks";
import { isTransferRow } from "@/lib/sales/transfer-day";
import { CollectTable, WaitingInvoices } from "./collect-box";
import { PendingPayments } from "./pending-payments";
import { ReceiptTable } from "./receipt-table";
import { TaskLink, type SummaryData } from "./task-link";
import { noticeClass } from "@/components/notice";
import { OpenLink } from "@/components/open-link";
import { panelClass } from "@/components/panel";
import { Status } from "@/components/status";
import { WorkActions, WorkCard, WorkFacts } from "@/components/work-card";
import { cn } from "@/lib/utils";

const disclosureClass = cn(panelClass, "p-5 [&>summary]:min-h-(--tap-min) [&>summary]:cursor-pointer [&>summary]:py-2 [&>summary]:text-md [&>summary]:font-semibold [&>summary:focus-visible]:outline-2 [&>summary:focus-visible]:outline-offset-2 [&>summary:focus-visible]:outline-primary [&[open]>summary]:mb-3");
const mutedClass = "text-sm text-muted-foreground";
const paperNote = (doc: FinancialDetail["documents"][number]) => <><span>{doc.number}</span><span>{formatDate(doc.document_date)}</span>{doc.state === "cancelled" && <span className="font-semibold text-danger-ink">ยกเลิกแล้ว</span>}</>;

/** การเงิน of a Taraville project: every stage's money in one place (ADR 0091). Each stage keeps its own card on its own tab. */
export function TaravilleMoney({ data }: { data: SummaryData }) {
  const { sale, finance, agreement, closeout, refunds, tasks } = data;
  if (!finance || !agreement) return null;
  const points = collectionPoints(data);
  // The table names the four points; this list keeps only what an amended contract added.
  const rows = agreement.instalments.filter(row => row.is_active && !(points.length > 0 && isPointRow(row))).sort((a, b) => a.position - b.position);
  const isWaiting = points.some(point => point.invoices.length > 0);
  // Booking money goes through its own row; this stays for money that belongs to no point.
  const canPrepareOther = findTask(tasks, "prepare-payment", undefined) && !points.some(point => point.receive?.name === "prepare-payment");
  // A paid invoice leaves its collection point, so this list is the only way back to it.
  const invoices = finance.documents.filter(doc => doc.kind === "invoice");
  const invoiceItem = (id: string) => { const row = agreement.instalments.find(item => item.invoice_document_id === id); return row && (isTransferRow(row) ? "ยอดวันโอน" : row.label); };
  return <>
    {!finance.issuer_ready && <p className={noticeClass}>ยังไม่ได้ตั้งค่าบริษัทผู้ออกเอกสาร ให้ผู้บริหารตั้งค่าก่อนยืนยันรับเงินและออกใบเสร็จ</p>}
    <PendingPayments data={data} payments={finance.pending} />
    {isWaiting && <WorkCard id="waiting" title="รอลูกค้าจ่าย"><WaitingInvoices caseId={sale.id} points={points} tasks={tasks} /></WorkCard>}
    {points.length > 0 && <WorkCard id="schedule" title="จุดเก็บเงิน" note={sale.status === "contracted" && agreement.is_settled ? "ชำระครบทุกงวดตามสัญญาแล้ว" : undefined}>
      <CollectTable caseId={sale.id} points={points} /></WorkCard>}
    {rows.length > 0 && <WorkCard id="other-rows" title="งวดอื่นตามสัญญา"><ul className="m-0 grid list-none divide-y p-0">{rows.map(row => <li key={row.id} className="grid gap-2 py-3">
      <p><strong>{row.label}</strong> สุทธิ {formatMoney(row.net_cents)} บาท{row.balance && (row.balance.outstanding_cents === "0" ? " ครบยอดแล้ว" : ` ค้าง ${formatMoney(row.balance.outstanding_cents)} บาท`)}</p>
      {row.needs_acceptance && <p className={mutedClass}>{row.accepted_at ? "ตรวจรับและลูกค้ายอมรับแล้ว" : "รอตรวจรับงานและหลักฐานลูกค้ายอมรับ"}</p>}
      <WorkActions>
        {row.invoice_document_id && <Link href={`/sales/documents/${row.invoice_document_id}`} prefetch={false}>เปิดใบแจ้งชำระ / สรุปเครดิต</Link>}
        <TaskLink data={data} name="acceptance" row={row.id} /><TaskLink data={data} name="issue-invoice" row={row.id} /><TaskLink data={data} name="prepare-instalment" row={row.id} />
        {row.invoice_document_id && <TaskLink data={data} name="cancel-invoice" row={row.invoice_document_id} />}
      </WorkActions>
    </li>)}</ul></WorkCard>}
    {canPrepareOther && <WorkCard id="prepare" title="เงินเข้าอื่น"><WorkActions><TaskLink data={data} name="prepare-payment" /></WorkActions></WorkCard>}
    <ReceiptTable caseId={sale.id} finance={finance} tasks={tasks} />
    {invoices.length > 0 && <details className={disclosureClass} id="invoices"><summary>ประวัติใบแจ้งชำระ ({invoices.length})</summary>
      <ul className="grid gap-3">{invoices.map(doc => <li key={doc.id}>
        <OpenLink href={`/sales/documents/${doc.id}`} title={["ใบแจ้งชำระ", invoiceItem(doc.id)].filter(Boolean).join(" ")} detail={paperNote(doc)} /></li>)}</ul>
    </details>}
    {closeout && <WorkCard title="ยอดปิดงานปัจจุบัน">
      <WorkFacts rows={[["ยอดที่บริษัทเก็บไว้", formatMoney(closeout.retained_cents)], ["รับสุทธิหลังหักยอดคืนแล้ว", formatMoney(closeout.received_cents)],
        ["ยังต้องรับ", formatMoney(closeout.remaining_cents)], ["ยังต้องคืน", formatMoney(closeout.refund_due_cents)]]} />
      <OpenLink href={`/sales/documents/${closeout.document_id}`} title="เปิดเอกสารยกเลิกการจอง" />
    </WorkCard>}
    {(finance.payments.length > 0 || refunds.length > 0) && <details className={disclosureClass} id="refunds" open><summary>คืนเงินจริง ({refunds.length})</summary>
      {!refunds.length && <p className={mutedClass}>ยังไม่มีคำขอคืนเงิน</p>}
      <ul className="grid gap-3">{refunds.map(refund => <li key={refund.id}>
        <p>{formatMoney(refund.amount_cents)} บาท · <Status tone={refundStates[refund.state].tone}>{refundStates[refund.state].label}</Status> · {refund.requested_by_name}</p>
        <p className={mutedClass}>{refund.reason}{refund.decision_note ? ` · ผลพิจารณา: ${refund.decision_note}` : ""}</p>
        {refund.document_id && <OpenLink className="my-3" href={`/sales/documents/${refund.document_id}`} title="เปิดเอกสารจ่ายคืน" />}
        <p><TaskLink data={data} name="decide-refund" row={refund.id} /> <TaskLink data={data} name="pay-refund" row={refund.id} /></p>
      </li>)}</ul>
      <p><TaskLink data={data} name="request-refund" /></p>
    </details>}
  </>;
}
