import { randomUUID } from "node:crypto";
import type { ReactNode } from "react";
import { UnsavedChangesGuard } from "@/app/(backoffice)/walkin/unsaved-changes-guard";
import { WorkCard, WorkFacts } from "@/components/work-card";
import { formatDate } from "@/lib/sales/date";
import { formatMoney } from "@/lib/sales/money";
import { SavedPaper } from "../../documents/[id]/saved-paper";
import { ContactForm } from "../contact-form";
import { PendingReceipt } from "./confirm-payment-task";
import { ChangeUnitTask, DecideRefundTask, PayRefundTask, ReleaseTask, RequestRefundTask } from "./exception-tasks";
import { WithdrawPaymentTask } from "./money-tasks";
import { PaperFrame } from "./paper-frame";
import { PaperSteps } from "./paper-steps";
import type { TaskData } from "./task-data";

// Forms that also open in a drawer or over a paper, each on a page of its own: what it is about on the left, the form on the right.

// Every one of them asks before what is typed is left behind.
const formId = "side-form";
const Beside = ({ label, about, children }: { label: string; about: ReactNode; children: ReactNode }) => <PaperFrame isForm label={label} paper={about}>
  <div className="min-h-0 p-4 min-[1024px]:overflow-y-auto">{children}<UnsavedChangesGuard formId={formId} /></div></PaperFrame>;

export function WithdrawPaymentPage(data: TaskData) {
  const payment = data.finance?.pending.find(item => item.id === data.row);
  return payment ? <Beside label="ถอนรายการรับเงิน" about={<PendingReceipt {...data} payment={payment} />}><WithdrawPaymentTask {...data} formId={formId} /></Beside> : null;
}

export function EditContactPage({ sale }: TaskData) {
  const kept = sale.customer_snapshot;
  return <Beside label="แก้ที่อยู่และเบอร์โทร" about={<WorkCard title="ที่ใช้อยู่ตอนนี้" note="ชื่อลูกค้าเป็นคู่สัญญา จึงแก้ที่นี่ไม่ได้"><WorkFacts rows={[["ลูกค้า", sale.customer_name], ["โทรศัพท์", kept?.phone || "—"], ["ที่อยู่", kept?.address || "—"]]} /></WorkCard>}>
    <ContactForm sale={sale} requestId={randomUUID()} formId={formId} /></Beside>;
}

/** The contract or booking the plot stands on. A sale that has neither yet shows the plot itself. */
function PlotPaper({ sale, finance, reservation, saved }: TaskData) {
  if (saved) return <SavedPaper doc={saved} isPreview />;
  const net = sale.net_price_cents;
  return <WorkCard title="แปลงที่จองอยู่"><WorkFacts rows={[["แปลง", finance?.plot ?? reservation?.summary?.plot ?? "—"], ["ลูกค้า", sale.customer_name], ["ราคาสุทธิ", net ? `${formatMoney(net)} บาท` : "—"]]} /></WorkCard>;
}
export const ChangeUnitPage = (data: TaskData) => <Beside label="เปลี่ยนแปลงที่จอง" about={<PlotPaper {...data} />}><ChangeUnitTask {...data} formId={formId} /></Beside>;
export const ReleasePage = (data: TaskData) => <Beside label="ปล่อยแปลง" about={<PlotPaper {...data} />}><ReleaseTask {...data} formId={formId} /></Beside>;

const refundSteps = ["ขอคืนเงิน", "พิจารณา", "บันทึกจ่ายคืน"];
function RefundPage({ data: { sale, finance, refunds, row }, step, children }: { data: TaskData; step: number; children: ReactNode }) {
  const refund = refunds.find(item => item.id === row);
  const payments = finance?.payments ?? [];
  const from = payments.find(payment => payment.id === refund?.root_payment_id);
  const sum = (key: "refunded_cents" | "reserved_refund_cents") => `${formatMoney(payments.reduce((total, payment) => total + BigInt(payment.totals[key] ?? "0"), BigInt(0)).toString())} บาท`;
  const received = payments.reduce((total, payment) => total + BigInt(payment.amount_cents), BigInt(0)).toString();
  const facts: [string, ReactNode][] = refund ? [["ลูกค้า", sale.customer_name], ["ยอดขอคืน", `${formatMoney(refund.amount_cents)} บาท`],
    ...(from ? [["คืนจากยอดรับ", `${formatMoney(from.amount_cents)} บาท · ${formatDate(from.paid_date)}`] as [string, string]] : []), ["ผู้ขอ", refund.requested_by_name]]
    : [["ลูกค้า", sale.customer_name], ["ยอดรับทั้งหมด", `${formatMoney(received)} บาท`], ["คืนแล้ว", sum("refunded_cents")], ["รอพิจารณาหรือรอจ่าย", sum("reserved_refund_cents")]];
  return <div className="grid min-w-0 gap-4">
    <PaperSteps label="ขั้นตอนคืนเงิน" steps={refundSteps} current={step} done={other => other < step} />
    <Beside label={refundSteps[step - 1]} about={<WorkCard title={refund ? "คำขอคืนเงิน" : "เงินที่รับจากลูกค้า"} note="คนขอกับคนอนุมัติต้องเป็นคนละคน เอกสารจ่ายคืนเงินออกให้หลังบันทึกจ่ายจริง"><WorkFacts rows={facts} />
      {refund && <p className="wrap-anywhere"><strong>เหตุผล</strong> {refund.reason}</p>}
      {refund?.decision_note && <p className="wrap-anywhere"><strong>ความเห็นผู้พิจารณา</strong> {refund.decision_note}</p>}
    </WorkCard>}>{children}</Beside>
  </div>;
}
export const RequestRefundPage = (data: TaskData) => <RefundPage data={data} step={1}><RequestRefundTask {...data} formId={formId} /></RefundPage>;
export const DecideRefundPage = (data: TaskData) => <RefundPage data={data} step={2}><DecideRefundTask {...data} formId={formId} /></RefundPage>;
export const PayRefundPage = (data: TaskData) => <RefundPage data={data} step={3}><PayRefundTask {...data} formId={formId} /></RefundPage>;
