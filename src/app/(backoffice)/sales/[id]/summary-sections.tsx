import { collectionPoints, isPointRow } from "@/lib/sales/collection-points";
import { isTransferRow } from "@/lib/sales/transfer-day";
import { CollectBox, WaitingInvoices } from "./collect-box";
import type { Reservation } from "@/lib/sales/reservation-models";
import Link from "next/link";
import { Receipt } from "lucide-react";
import type { ReactNode } from "react";
import { refundStates, type SalesCase } from "@/lib/sales/models";
import type { FinancialDetail } from "@/lib/sales/financial-models";
import type { AgreementDetail } from "@/lib/sales/agreement-models";
import type { Refund } from "@/lib/sales/refund-models";
import { formatMoney } from "@/lib/sales/money";
import { formatDate } from "@/lib/sales/date";
import { findTask, taskHref, taskLabels, type Task, type TaskName } from "@/lib/sales/tasks";
import { BkpDocuments } from "./bkp-documents";
import { TaravilleDocuments } from "./taraville-documents";
import { DownPlanPanel } from "./down-plan-panel";
import { PendingPayments } from "./pending-payments";
export { PendingPayments } from "./pending-payments";
import { factsClass } from "@/components/facts";
import * as ws from "./workspace-styles";
import { panelClass } from "@/components/panel";
import { noticeClass } from "@/components/notice";
import { Status } from "@/components/status";
import { OpenLink } from "@/components/open-link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const moneyDisclosureClass = cn(panelClass, "[&>summary]:min-h-11 [&>summary]:cursor-pointer [&>summary]:py-2 [&>summary]:text-md [&>summary]:font-semibold [&>summary:focus-visible]:outline-2 [&>summary:focus-visible]:outline-offset-2 [&>summary:focus-visible]:outline-primary [&[open]>summary]:mb-3");

export type Closeout = { document_id: string; retained_cents: string; received_cents: string; remaining_cents: string; refund_due_cents: string } | null;
export type SummaryData = {
  sale: SalesCase; finance: FinancialDetail | null; agreement: AgreementDetail | null; refunds: Refund[]; closeout: Closeout; tasks: Task[]; reservation?: Reservation | null;
  summary?: { net: string | null; received: string; outstanding: string | null } | null;
  work: { id: string; position: number; progress_percent: number | null; accepted: boolean }[];
};
const managementActions: Partial<Record<TaskName, { title: string; description: string }>> = {
  assign: { title: "เปลี่ยนผู้รับผิดชอบ", description: "มอบหมายงานนี้ให้ผู้ดูแลคนใหม่" },
  amend: { title: "แก้ไขสัญญา", description: "ปรับยอดงวดหรือขอบเขตงานตามข้อตกลงที่ลงนามแล้ว" },
  close: { title: "ปิดงานตามข้อตกลง", description: "หยุดออกงวดใหม่และสรุปยอดตามข้อตกลงปิดงาน" },
  "change-unit": { title: "เปลี่ยนแปลงที่จอง", description: "เลือกแปลงใหม่ให้รายการขายนี้" },
  release: { title: "ปล่อยแปลงหลังปิดงาน", description: "คืนแปลงที่ยังกันไว้ให้กลับมาเปิดขายได้" },
  "request-refund": { title: "ขอคืนเงิน", description: "ส่งคำขอให้ผู้มีสิทธิ์พิจารณาก่อนจ่ายคืน" },
};

/** A link to a task, shown only when the registry says the reader may open it. */
function TaskLink({ data, name, row, children, variant = "outline" }: { data: SummaryData; name: TaskName; row?: string; children?: ReactNode; variant?: "default" | "outline" }) {
  if (!findTask(data.tasks, name, row)) return null;
  return <Link className={buttonVariants({ variant, size: "auto" })} href={taskHref(data.sale.id, name, row)} prefetch={false}>{children ?? taskLabels[name]}</Link>;
}

export function OverviewSection({ data, houseBrief }: { data: SummaryData; houseBrief: ReactNode }) {
  const { sale, work } = data;
  const exceptions = data.tasks.filter(task => task.group === "exception" && !task.row);
  const managementTasks = [
    ...exceptions.filter(task => task.name === "assign"),
    ...exceptions.filter(task => task.name !== "assign" && task.name !== "close"),
    ...exceptions.filter(task => task.name === "close"),
  ];
  return <>
    <section className={panelClass}><h2>{sale.brand === "BAAN_KUNAPAP" && sale.can_finance ? "ข้อมูลลูกค้าและโครงการ" : "ข้อมูลงาน"}</h2><dl className={factsClass}>
      <div><dt>ผู้รับผิดชอบงาน/รายการขาย</dt><dd>{sale.responsible_name}</dd></div><div><dt>เจ้าของ Lead ปัจจุบัน</dt><dd>{sale.lead_owner_name}</dd></div>
      {sale.brand === "TARAVILLE" && <>
        <div id="handover"><dt>วันโอนกรรมสิทธิ์</dt><dd>{sale.transfer_date ? formatDate(sale.transfer_date) : "—"}</dd></div>
        <div><dt>วันส่งมอบบ้าน</dt><dd>{sale.handover_date ? formatDate(sale.handover_date) : "—"}</dd></div>
      </>}
      {sale.can_finance && <>
        {sale.brand === "TARAVILLE" && <>
          <div><dt>แปลง/บ้าน</dt><dd>{sale.unit_label ?? "—"}</dd></div>
          <div><dt>ราคาขาย</dt><dd>{sale.list_price_cents != null ? `${formatMoney(sale.list_price_cents)} บาท` : "—"}</dd></div>
          <div><dt>ราคาสุทธิ</dt><dd>{sale.net_price_cents != null ? `${formatMoney(sale.net_price_cents)} บาท` : "—"}</dd></div>
        </>}
        <div><dt>โทรศัพท์ลูกค้า</dt><dd>{sale.customer_snapshot?.phone || "—"}</dd></div><div><dt>ที่อยู่ลูกค้า</dt><dd>{sale.customer_snapshot?.address || "—"}</dd></div>
      </>}
    </dl><p><Link href={`/leads/${sale.lead_id}`} prefetch={false}>เปิด Lead ต้นทาง</Link>{" "}<TaskLink data={data} name="edit-case" />{" "}<TaskLink data={data} name="record-handover" />{" "}<TaskLink data={data} name="complete-case" /></p></section>
    {houseBrief}
    {!sale.can_finance && <p className={noticeClass}>คุณดูข้อมูลงานได้ แต่ไม่มีสิทธิ์ดูเอกสารและข้อมูลการเงินของรายการนี้ ให้ผู้บริหารตรวจสอบสิทธิ์หากจำเป็นต้องใช้</p>}
    {work.length > 0 && <section className={panelClass}><h2>ตรวจรับงานก่อสร้าง</h2><ul className={sale.brand === "BAAN_KUNAPAP" ? ws.rows : "grid gap-3"}>
      {work.map(item => sale.brand === "BAAN_KUNAPAP" ? <li key={item.id} className={ws.card}>
        <div className={ws.rowHeading}><strong>งวดที่ {item.position}{item.progress_percent == null ? "" : ` · ความคืบหน้า ${item.progress_percent}%`}</strong>
          <Status tone={item.accepted ? "success" : "waiting"}>{item.accepted ? "ตรวจรับแล้ว" : "รอตรวจรับ"}</Status></div>
        <div className={ws.actions}><TaskLink data={data} name="acceptance" row={item.id} /></div>
      </li> : <li key={item.id}>งวดที่ {item.position}{item.progress_percent == null ? "" : ` · ความคืบหน้า ${item.progress_percent}%`} · {item.accepted ? "ตรวจรับแล้ว" : "รอตรวจรับ"}{" "}
        <TaskLink data={data} name="acceptance" row={item.id} /></li>)}</ul></section>}
    {managementTasks.length > 0 && <section className={panelClass} id="manage" aria-labelledby="manage-title">
      <h2 id="manage-title">{sale.brand === "BAAN_KUNAPAP" ? "จัดการโครงการ" : "จัดการรายการขาย"}</h2>
      <ul className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-3 [&_li[data-close=true]]:col-span-full [&_li[data-close=true]_strong]:text-danger-ink">{managementTasks.map(task => {
        const action = task.name === "close" && sale.brand === "TARAVILLE"
          ? { title: task.label, description: "ยกเลิกแล้วแปลงจะว่างให้จองใหม่ได้ทันที เลือกคืนหรือไม่คืนเงินได้" } : managementActions[task.name];
        return <li key={task.name} data-close={task.name === "close"}>
          <Link className={cn(buttonVariants({ variant: "outline", size: "auto" }), "flex h-full w-full justify-between gap-3 px-4 py-3 hover:border-primary hover:bg-accent [&_strong]:block")} href={taskHref(sale.id, task.name)} prefetch={false}>
            <span><strong>{action?.title ?? task.label}</strong>
              {action && <span className="block mt-1 text-sm font-normal text-muted-foreground">{action.description}</span>}
            </span>
            <span aria-hidden="true">→</span>
          </Link>
        </li>;
      })}</ul>
    </section>}
  </>;
}

export function DocumentsSection({ data }: { data: SummaryData }) {
  const { sale, finance, agreement } = data;
  if (!finance || !agreement) return null;
  if (sale.brand === "BAAN_KUNAPAP") return <BkpDocuments data={data} />;
  const history = agreement.documents.filter(doc => doc.kind === "amendment" || doc.kind === "closeout");
  return <>
    {sale.brand === "TARAVILLE" && <TaravilleDocuments caseId={sale.id} status={sale.status} documents={finance.documents} reservation={data.reservation} tasks={data.tasks} points={collectionPoints(data)} isSettlementOutdated={!!finance.settlement_outdated}
      handover={{ transferDate: sale.transfer_date, handoverDate: sale.handover_date }} />}
    {history.length > 0 && <section className={panelClass}><h2>{sale.brand === "TARAVILLE" ? "ข้อตกลงแก้ไขและยกเลิก" : "ข้อตกลงแก้ไขและปิดงาน"}</h2>
      <div className="grid gap-3">{history.map(doc => <OpenLink key={doc.id} href={`/sales/documents/${doc.id}`} detail={doc.number}
        title={doc.kind === "amendment" ? "เปิดข้อตกลงแก้ไข" : sale.brand === "TARAVILLE" ? "เปิดเอกสารยกเลิกการจอง" : "เปิดข้อตกลงปิดงาน"} />)}</div></section>}
  </>;
}

export function MoneySection({ data }: { data: SummaryData }) {
  const { sale, finance, agreement, closeout, refunds } = data;
  if (!finance || !agreement) return null;
  // ADR 0090: Taraville down payments are shown as one plan, not as rows of their own.
  const isDown = (label: string) => sale.brand === "TARAVILLE" && label.startsWith("เงินดาวน์");
  const hasDownPlan = agreement.instalments.some(row => isDown(row.label));
  // The four points show their own rows; the list keeps only what an amended contract added.
  const points = collectionPoints(data);
  const rows = agreement.instalments.filter(row => row.is_active && !(points.length > 0 && isPointRow(row)) && !isDown(row.label)).sort((a, b) => a.position - b.position);
  const waiting = points.reduce((count, point) => count + point.invoices.length, 0);
  // Booking money goes through its own box; this stays for money that belongs to no point.
  const canPrepareOther = findTask(data.tasks, "prepare-payment", undefined) && !points.some(point => point.receive?.name === "prepare-payment");
  const receiptCount = finance.documents.filter(doc => doc.kind === "receipt").length;
  // A paid invoice leaves its collection point, so this list is the only way back to it.
  const invoices = finance.documents.filter(doc => doc.kind === "invoice");
  const invoiceItem = (id: string) => { const row = agreement.instalments.find(item => item.invoice_document_id === id); return row && (isTransferRow(row) ? "ยอดวันโอน" : row.label); };
  return <>
    {!finance.issuer_ready && <p className={noticeClass}>ยังไม่ได้ตั้งค่าบริษัทผู้ออกเอกสาร ให้ผู้บริหารตั้งค่าก่อนยืนยันรับเงินและออกใบเสร็จ</p>}
    <PendingPayments data={data} payments={finance.pending} />
    {waiting > 0 && <section className={panelClass} id="waiting"><h2>รอลูกค้าจ่าย</h2>
      <div className="grid gap-3"><WaitingInvoices caseId={sale.id} points={points} tasks={data.tasks} /></div></section>}
    {points.length > 0 && <section className={panelClass} id="schedule"><h2>จุดเก็บเงิน</h2>
      <div className="grid gap-3 sm:grid-cols-2">{points.map(point => <CollectBox key={point.key} caseId={sale.id} point={point} id={`collect-${point.key}`} />)}</div>
      {!hasDownPlan && findTask(data.tasks, "add-down-payment", undefined) && <p className="mt-3"><TaskLink data={data} name="add-down-payment" /></p>}
      {sale.status === "contracted" && agreement.is_settled && <p className={noticeClass}>ชำระครบทุกงวดตามสัญญาแล้ว</p>}
    </section>}
    {hasDownPlan && sale.net_price_cents && <DownPlanPanel price={sale.net_price_cents} instalments={agreement.instalments}
      rowAction={id => <TaskLink data={data} name="issue-invoice" row={id} />}
      invoiceAction={id => <TaskLink data={data} name="cancel-invoice" row={id} />}
      actions={<><TaskLink data={data} name="add-down-payment" /><TaskLink data={data} name="merge-down-payments" /><TaskLink data={data} name="restore-down-payments" /></>} />}
    {rows.length > 0 && <section className={panelClass} id="other-rows"><h2>งวดอื่นตามสัญญา</h2>
      <ul className="grid gap-3">{rows.map(row => <li key={row.id}>
        <p><strong>{row.label}</strong> สุทธิ {formatMoney(row.net_cents)} บาท{row.balance && (row.balance.outstanding_cents === "0" ? " ครบยอดแล้ว" : ` ค้าง ${formatMoney(row.balance.outstanding_cents)} บาท`)}</p>
        {row.needs_acceptance && <p className="text-sm text-muted-foreground">{row.accepted_at ? "ตรวจรับและลูกค้ายอมรับแล้ว" : "รอตรวจรับงานและหลักฐานลูกค้ายอมรับ"}</p>}
        {row.invoice_document_id && <OpenLink className="my-3" href={`/sales/documents/${row.invoice_document_id}`} title="เปิดใบแจ้งชำระ / สรุปเครดิต" />}
        <p><TaskLink data={data} name="acceptance" row={row.id} /> <TaskLink data={data} name="issue-invoice" row={row.id} /> <TaskLink data={data} name="prepare-instalment" row={row.id} />{row.invoice_document_id && <> <TaskLink data={data} name="cancel-invoice" row={row.invoice_document_id} /></>}</p>
      </li>)}</ul>
    </section>}
    {canPrepareOther && <section className={panelClass} id="prepare"><h2>เงินเข้าอื่น</h2><p><TaskLink data={data} name="prepare-payment" /></p></section>}
    <details className={moneyDisclosureClass} id="receipts" open><summary>ประวัติใบเสร็จรับเงิน ({receiptCount})</summary>
      {!finance.documents.some(doc => doc.kind === "receipt") && <p className="text-sm text-muted-foreground">ยังไม่มีใบเสร็จ</p>}
      <ul className="grid gap-3">{finance.documents.filter(doc => doc.kind === "receipt").map(doc => <li className="flex flex-wrap items-center gap-3" key={doc.id}>
        <OpenLink className="min-w-64 flex-1" href={`/sales/documents/${doc.id}`} icon={Receipt} title={`ใบเสร็จ ${doc.amount_cents ? `${formatMoney(doc.amount_cents)} บาท` : "—"}`}
          detail={<><span>{doc.number}</span><span>{formatDate(doc.document_date)}</span>{doc.state === "cancelled" && <span className="font-semibold text-danger-ink">ยกเลิกแล้ว</span>}</>} />
        <TaskLink data={data} name="fix-receipt" row={doc.id} /></li>)}</ul>
    </details>
    {invoices.length > 0 && <details className={moneyDisclosureClass} id="invoices"><summary>ประวัติใบแจ้งชำระ ({invoices.length})</summary>
      <ul className="grid gap-3">{invoices.map(doc => <li key={doc.id}>
        <OpenLink href={`/sales/documents/${doc.id}`} title={["ใบแจ้งชำระ", invoiceItem(doc.id)].filter(Boolean).join(" ")}
          detail={<><span>{doc.number}</span><span>{formatDate(doc.document_date)}</span>{doc.state === "cancelled" && <span className="font-semibold text-danger-ink">ยกเลิกแล้ว</span>}</>} /></li>)}</ul>
    </details>}
    {closeout && <section className={panelClass}><h2>ยอดปิดงานปัจจุบัน</h2>
      <dl className={factsClass}>
        <div><dt>{sale.brand === "TARAVILLE" ? "ยอดที่บริษัทเก็บไว้" : "ยอดตามข้อตกลงปิดงาน"}</dt><dd>{formatMoney(closeout.retained_cents)} บาท</dd></div>
        <div><dt>รับสุทธิหลังหักยอดคืนแล้ว</dt><dd>{formatMoney(closeout.received_cents)} บาท</dd></div>
        <div><dt>ยังต้องรับ</dt><dd>{formatMoney(closeout.remaining_cents)} บาท</dd></div>
        <div><dt>ยังต้องคืน</dt><dd>{formatMoney(closeout.refund_due_cents)} บาท</dd></div>
      </dl>
      <OpenLink className="mt-3" href={`/sales/documents/${closeout.document_id}`} title={sale.brand === "TARAVILLE" ? "เปิดเอกสารยกเลิกการจอง" : "เปิดข้อตกลงปิดงาน"} />
    </section>}
    {(finance.payments.length > 0 || refunds.length > 0) && <details className={moneyDisclosureClass} id="refunds" open><summary>คืนเงินจริง ({refunds.length})</summary>
      {!refunds.length && <p className="text-sm text-muted-foreground">ยังไม่มีคำขอคืนเงิน</p>}
      <ul className="grid gap-3">{refunds.map(refund => <li key={refund.id}>
        <p>{formatMoney(refund.amount_cents)} บาท · <Status tone={refundStates[refund.state].tone}>{refundStates[refund.state].label}</Status> · {refund.requested_by_name}</p>
        <p className="text-sm text-muted-foreground">{refund.reason}{refund.decision_note ? ` · ผลพิจารณา: ${refund.decision_note}` : ""}</p>
        {refund.document_id && <OpenLink className="my-3" href={`/sales/documents/${refund.document_id}`} title="เปิดเอกสารจ่ายคืน" />}
        <p><TaskLink data={data} name="decide-refund" row={refund.id} /> <TaskLink data={data} name="pay-refund" row={refund.id} /></p>
      </li>)}</ul>
      <p><TaskLink data={data} name="request-refund" /></p>
    </details>}
  </>;
}
