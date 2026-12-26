import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Status, type StatusTone } from "@/components/status";
import { WorkActions, WorkCard, WorkFacts, WorkTable } from "@/components/work-card";
import { pointTabs, type CollectionPoint, type OpenInvoice } from "@/lib/sales/collection-points";
import { formatDate } from "@/lib/sales/date";
import { formatMoney } from "@/lib/sales/money";
import { findTask, taskHref, type Task } from "@/lib/sales/tasks";

// The next-step box is the only primary action on the page (ADR 0090), so every button here is secondary.
const buttonClass = buttonVariants({ variant: "outline", size: "auto" });
function TaskButton({ caseId, task, children }: { caseId: string; task?: Task; children: string }) {
  return task ? <Link className={buttonClass} href={taskHref(caseId, task.name, task.row)} prefetch={false}>{children}</Link> : null;
}

function pointState(point: CollectionPoint): [StatusTone, string] {
  if (point.outstanding === "0") return ["success", "ชำระครบแล้ว"];
  if (point.invoices.length) return ["waiting", "รอลูกค้าจ่าย"];
  if (point.note && !point.receive) return ["inactive", "ยังไม่ถึงขั้นนี้"];
  return ["progress", point.outstanding === point.total ? "ยังไม่ได้ชำระ" : "ชำระบางส่วน"];
}
const paid = (point: CollectionPoint) => (BigInt(point.total) - BigInt(point.outstanding)).toString();
const invoiceNote = (invoice: OpenInvoice) => `ใบแจ้งชำระ ${invoice.number ?? "ไม่มีเลขที่"}${invoice.dueDate ? ` ครบกำหนด ${formatDate(invoice.dueDate)}` : ""}`;

/** The money of one stage, on that stage's tab: what is owed, its open invoices, issue and receive. */
export function CollectCard({ caseId, point }: { caseId: string; point: CollectionPoint }) {
  const [tone, state] = pointState(point);
  return <WorkCard title={point.label} status={<Status tone={tone}>{state}</Status>}>
    <WorkFacts rows={[["ยอด", formatMoney(point.total)], ["รับแล้ว", formatMoney(paid(point))], ["ค้าง", formatMoney(point.outstanding)]]} />
    {point.note && <p className="text-sm text-muted-foreground">{point.note}</p>}
    {point.invoices.map(invoice => <p key={invoice.id} className="text-sm"><Link href={`/sales/documents/${invoice.id}`} prefetch={false}>{invoiceNote(invoice)}</Link></p>)}
    <WorkActions>
      <TaskButton caseId={caseId} task={point.receive}>รับเงิน</TaskButton>
      <TaskButton caseId={caseId} task={point.issue}>ออกใบแจ้งชำระ</TaskButton>
      {point.extra.map(task => <TaskButton key={task.name} caseId={caseId} task={task}>{task.label}</TaskButton>)}
    </WorkActions>
  </WorkCard>;
}

/** Every collection point in one table; each name opens the tab of its stage. */
export function CollectTable({ caseId, points }: { caseId: string; points: CollectionPoint[] }) {
  return <WorkTable label="จุดเก็บเงิน" head={<><th scope="col">รายการ</th><th scope="col" data-amount>ยอด</th><th scope="col" data-amount>รับแล้ว</th><th scope="col">สถานะ</th><th scope="col"><span className="sr-only">ทำต่อ</span></th></>}>
    {points.map(point => { const [tone, state] = pointState(point); return <tr key={point.key} id={`collect-${point.key}`} className="scroll-mt-6">
      <th scope="row"><Link className="font-semibold text-primary" href={`/sales/${caseId}?tab=${pointTabs[point.key]}`} prefetch={false}>{point.label}</Link>
        {point.note && <span className="block text-xs text-muted-foreground">{point.note}</span>}</th>
      <td data-amount data-label="ยอด" className="font-semibold">{formatMoney(point.total)}</td>
      <td data-amount data-label="รับแล้ว">{formatMoney(paid(point))}</td>
      <td><Status tone={tone}>{state}</Status></td>
      <td className="text-end!"><TaskButton caseId={caseId} task={point.receive}>รับเงิน</TaskButton></td>
    </tr>; })}
  </WorkTable>;
}

/** Invoices the customer has not paid in full, one box each. */
export function WaitingInvoices({ caseId, points, tasks }: { caseId: string; points: CollectionPoint[]; tasks: Task[] }) {
  return points.flatMap(point => point.invoices.map(invoice => <div key={invoice.id} className="flex flex-wrap items-center justify-between gap-4 rounded-lg bg-warn-tint p-4">
    <div className="grid gap-1"><p className="font-semibold">{invoice.label}</p>
      <p className="text-lg font-semibold tabular-nums">ค้าง {formatMoney(invoice.outstanding)} บาท</p>
      <p className="text-sm text-muted-foreground">{invoiceNote(invoice)}</p></div>
    <WorkActions>
      <TaskButton caseId={caseId} task={point.receive}>รับเงิน</TaskButton>
      <Link className={buttonClass} href={`/sales/documents/${invoice.id}`} prefetch={false}>เปิดใบแจ้งชำระ</Link>
      <TaskButton caseId={caseId} task={findTask(tasks, "cancel-invoice", invoice.id)}>ยกเลิกใบนี้</TaskButton>
    </WorkActions>
  </div>));
}
