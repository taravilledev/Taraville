import { formatMoney } from "@/lib/sales/money";
import { cancelDesignInvoice, issueDesignInvoice, prepareDesignPayment } from "../../design-billing-actions";
import { SavedPaper } from "../../documents/[id]/saved-paper";
import { CancelInvoiceForm } from "./cancel-invoice-form";
import { InvoiceOnPaper, ReceiveOnPaper } from "./money-tasks";
import { designFee } from "./paper-panels";
import { taskHref } from "@/lib/sales/tasks";
import { idOf, type TaskData } from "./task-data";

const labels = ["ส่งมอบแบบแปลน", "ส่งมอบ 3D", "ส่งมอบครบ"];
const delivered = ["ส่งมอบแบบแปลนให้ลูกค้าแล้ว", "ส่งมอบ 3D ให้ลูกค้าแล้ว", "ส่งมอบครบทุกรายการให้ลูกค้าแล้ว"];
/** ADR 0058: billing waits for the delivery, and an issued bill is not edited. */
export function IssueDesignInvoiceTask(data: TaskData) {
  const { sale, finance, row } = data, position = Number(row);
  const amount = finance?.design_plan?.instalments[position - 1];
  if (!amount || !Number.isInteger(position) || position < 1 || position > 3) return null;
  return <InvoiceOnPaper data={data} action={issueDesignInvoice.bind(null, idOf(sale, sale.id, finance?.version))} hiddenFields={{ position: String(position) }}
    label={`ค่าออกแบบ งวดที่ ${position} · ${labels[position - 1]}`} amountCents={amount} grossCents={amount}
    before={{ label: delivered[position - 1], note: `งวดนี้เก็บเมื่อ${labels[position - 1]} ออกแล้วแก้ไม่ได้ ถ้าผิดต้องยกเลิกแล้วออกใบใหม่` }}
    deal={designFee(data)} />;
}
export function PrepareDesignPaymentTask(data: TaskData) {
  const { sale, finance, row, tasks = [] } = data;
  const bill = finance?.design_bills.find(item => item.id === row && item.state === "issued");
  if (!bill || bill.pending_id || bill.has_confirmed_payment || BigInt(bill.received_cents) > BigInt(0)) return null;
  const canCancel = tasks.some(task => task.name === "cancel-design-invoice" && task.row === bill.id);
  return <ReceiveOnPaper data={data} action={prepareDesignPayment.bind(null, idOf(sale, bill.id, finance?.version))} items={[{ kind: "design_fee", description: bill.label, owed: bill.amount_cents, isFixed: true }]}
    deal={{ title: "ยอดตามใบแจ้งชำระ", shut: { why: "รับเต็มยอดตามใบแจ้งชำระที่ออกแล้ว ถ้ายอดผิดให้ยกเลิกใบแจ้งชำระแล้วออกใหม่",
      page: canCancel ? { href: taskHref(sale.id, "cancel-design-invoice", bill.id), label: "ไปยกเลิกใบแจ้งชำระ" } : undefined } }} />;
}
export function CancelDesignInvoiceTask({ sale, finance, row, saved }: TaskData) {
  const bill = finance?.design_bills.find(item => item.id === row && item.state === "issued");
  if (!bill || !saved || bill.pending_id || bill.has_confirmed_payment || BigInt(bill.received_cents) > BigInt(0)) return null;
  return <CancelInvoiceForm action={cancelDesignInvoice.bind(null, idOf(sale, bill.id, finance?.version))} paper={<SavedPaper doc={saved} isPreview />}
    facts={[["เลขที่", saved.number], ["รายการ", bill.label], ["ยอด", `${formatMoney(bill.amount_cents)} บาท`]]}
    effect="บิลเดิมยังอยู่ในประวัติ การยกเลิกบิลนี้ไม่ลบรายการรับเงินจริง และไม่ได้ปลดล็อกแพ็กเกจที่เคยรับเงินแล้ว" />;
}
