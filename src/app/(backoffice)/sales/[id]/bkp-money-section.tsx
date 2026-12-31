import Link from "next/link";
import { refundStates } from "@/lib/sales/models";
import { formatMoney } from "@/lib/sales/money";
import { findTask, taskHref } from "@/lib/sales/tasks";
import { collectionRows, collectionSummary } from "@/lib/sales/finance-collection";
import type { SummaryData } from "./task-link";
import { PendingPayments } from "./pending-payments";
import { MoneyDrawer } from "./money-drawers";
import { BillingNoteCard } from "./billing-note-card";
import { FinanceCollection } from "./finance-collection";
import { ReceiptTable } from "./receipt-table";
import { noticeClass } from "@/components/notice";
import { Status } from "@/components/status";
import { WorkActions, WorkCard, WorkFacts } from "@/components/work-card";
import { buttonVariants } from "@/components/ui/button";

const outline = buttonVariants({ variant: "outline", size: "auto" });

export function BkpMoneySection({ data, staffId, isExecutive }: { data: SummaryData; staffId: string; isExecutive: boolean }) {
  const { sale, finance, agreement, closeout, refunds, tasks } = data;
  if (!finance || !agreement) return null;
  const isClosed = sale.status === "cancelled";
  const totals = collectionSummary(finance, agreement, isClosed ? closeout?.remaining_cents : undefined, isClosed);
  const rows = collectionRows(sale.id, finance, agreement, tasks, isClosed);
  const drawerData = { sale, finance, agreement, refunds, work: data.work, staffId };
  // A contract row whose next step is the acceptance form opens it in a drawer; every other row keeps its link (paper pages).
  const drawers = Object.fromEntries(rows.filter(row => row.group === "contract" && row.primaryAction && findTask(tasks, "acceptance", row.id))
    .map(row => [row.id, <MoneyDrawer key={row.id} task="acceptance" row={row.id} data={drawerData} label={row.primaryAction?.label} />]));
  const hasLegacyDesign = finance.design_legacy_has_payments || BigInt(finance.design_legacy_received_cents) > BigInt(0);
  const prepare = findTask(tasks, "prepare-payment", undefined);
  const requestRefund = findTask(tasks, "request-refund", undefined);
  const activeRefunds = refunds.filter(refund => ["pending", "approved"].includes(refund.state));
  const notes = isClosed ? {} : {
    design: totals.isDesignIncluded ? "รวมในราคาสัญญาแล้ว" : totals.designRemaining === null ? undefined : `คงเหลือ ${formatMoney(totals.designRemaining)} บาท`,
    contract: totals.contractRemaining === null ? undefined : agreement.is_settled ? "ชำระครบทุกงวดตามสัญญาแล้ว" : `คงเหลือ ${formatMoney(totals.contractRemaining)} บาท`,
  };
  return <>
    {isClosed && <p className={noticeClass}>โครงการนี้ยกเลิกแล้ว รายการค่าแบบและงวดเดิมด้านล่างใช้สำหรับอ้างอิง ยอดที่ยังต้องรับยึดตามสรุปปิดงาน</p>}
    {!finance.issuer_ready && <p className={noticeClass}>ยังไม่ได้ตั้งค่าบริษัทผู้ออกเอกสาร ให้ผู้บริหารตั้งค่าก่อนยืนยันรับเงินและออกใบเสร็จ</p>}
    {totals.isDesignIncluded && finance.pending.some(payment => payment.kind === "design_fee") && <p className={noticeClass}>มีเงินค่าแบบที่เตรียมไว้ก่อนลงนาม ตรวจหลักฐานและยอดตามสัญญาก่อนยืนยัน เพื่อป้องกันการเรียกเก็บซ้ำ</p>}
    <PendingPayments data={data} payments={finance.pending} />
    {hasLegacyDesign && <p className={noticeClass}>ยอดรับจริงรวมเงินค่าแบบเดิมแล้ว แต่ยังไม่ระบุว่าชำระบิลใด กรุณาตรวจประวัติรับเงินก่อนเรียกเก็บซ้ำ</p>}
    {isClosed && (closeout ? <WorkCard title="ยอดปิดงานปัจจุบัน">
      <WorkFacts rows={[["ยอดตามข้อตกลงปิดงาน", formatMoney(closeout.retained_cents)], ["รับสุทธิหลังหักยอดคืนแล้ว", formatMoney(closeout.received_cents)],
        ["ยังต้องรับ", formatMoney(closeout.remaining_cents)], ["ยังต้องคืน", formatMoney(closeout.refund_due_cents)]]} />
      <WorkActions><Link className={outline} href={`/sales/documents/${closeout.document_id}`} prefetch={false}>เปิดข้อตกลงปิดงาน</Link></WorkActions>
    </WorkCard> : <p className={noticeClass}>ยังไม่มีสรุปปิดงาน</p>)}
    <FinanceCollection rows={rows} caseId={sale.id} notes={notes} isClosed={isClosed} drawers={drawers} />
    <BillingNoteCard data={data} isExecutive={isExecutive} />
    {prepare && <WorkCard id="prepare" title="เงินเข้าอื่นของโครงการ" note="หากรับเงินตามรายการ ให้ใช้ปุ่มของรายการนั้นเพื่อผูกยอดให้ถูกต้อง ไม่ใช้กับใบวางบิลงานเพิ่ม เพราะยอดจะไปรวมกับเงินของสัญญา">
      <WorkActions><Link className={outline} href={taskHref(sale.id, prepare.name)} prefetch={false}>บันทึกเงินเข้าอื่น</Link></WorkActions></WorkCard>}
    <ReceiptTable caseId={sale.id} finance={finance} tasks={tasks} />
    {(refunds.length > 0 || requestRefund) && <WorkCard id="refunds" title={`คืนเงินจริง (${refunds.length})`} note={activeRefunds.length ? `รอดำเนินการ ${activeRefunds.length} รายการ` : refunds.length ? undefined : "ยังไม่มีคำขอคืนเงิน"}>
      {refunds.length > 0 && <ul className="m-0 grid list-none divide-y p-0">{refunds.map(refund => {
        const decide = findTask(tasks, "decide-refund", refund.id), pay = findTask(tasks, "pay-refund", refund.id);
        return <li key={refund.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 first:pt-0">
          <div className="min-w-0 wrap-anywhere"><p className="flex flex-wrap items-center gap-2"><strong className="font-semibold tabular-nums">{formatMoney(refund.amount_cents)} บาท</strong><Status tone={refundStates[refund.state].tone}>{refundStates[refund.state].label}</Status></p>
            <p className="text-sm text-muted-foreground">{refund.requested_by_name} · {refund.reason}{refund.decision_note ? ` · ผลพิจารณา: ${refund.decision_note}` : ""}</p></div>
          <WorkActions>
            {decide && <MoneyDrawer task="decide-refund" row={refund.id} data={drawerData} label="พิจารณาคืนเงิน" />}
            {pay && <MoneyDrawer task="pay-refund" row={refund.id} data={drawerData} label="บันทึกจ่ายคืน" />}
            {refund.document_id && <Link className={outline} href={`/sales/documents/${refund.document_id}`} prefetch={false}>เปิดเอกสารจ่ายคืน</Link>}
          </WorkActions></li>;
      })}</ul>}
      {requestRefund && <WorkActions><MoneyDrawer task="request-refund" data={drawerData} label="ขอคืนเงิน" /></WorkActions>}
    </WorkCard>}
  </>;
}
