import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { OpenLink } from "@/components/open-link";
import { Status, type StatusTone } from "@/components/status";
import type { CollectionPoint } from "@/lib/sales/collection-points";
import { formatDate } from "@/lib/sales/date";
import { formatMoney } from "@/lib/sales/money";
import { findTask, taskHref, type Task } from "@/lib/sales/tasks";

// The next-step box is the only primary action on the page (ADR 0090), so every button here is secondary.
const buttonClass = buttonVariants({ variant: "outline", size: "auto" });
const amountClass = "m-0 text-lg font-semibold tabular-nums";
function TaskButton({ caseId, task, children }: { caseId: string; task?: Task; children: string }) {
  return task ? <Link className={buttonClass} href={taskHref(caseId, task.name, task.row)} prefetch={false}>{children}</Link> : null;
}

function pointState(point: CollectionPoint): [StatusTone, string] {
  if (point.outstanding === "0") return ["success", "ชำระครบแล้ว"];
  if (point.invoices.length) return ["waiting", "รอลูกค้าจ่าย"];
  if (point.note && !point.receive) return ["inactive", "ยังไม่ถึงขั้นนี้"];
  return ["progress", point.outstanding === point.total ? "ยังไม่ได้ชำระ" : "ชำระบางส่วน"];
}

/** One collection point: what is owed, its state, issue and receive. The same box in the money tab and on the stage card. */
export function CollectBox({ caseId, point, id }: { caseId: string; point: CollectionPoint; id?: string }) {
  const [tone, state] = pointState(point);
  return <div className="grid content-start gap-3 scroll-mt-6 rounded-lg border p-4" id={id}>
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="m-0 text-base font-semibold">{point.label}</h3><Status tone={tone}>{state}</Status></div>
    <div><p className={amountClass}>{point.outstanding === "0" ? formatMoney(point.total) : `ค้าง ${formatMoney(point.outstanding)}`} บาท</p>
      {point.outstanding !== "0" && point.outstanding !== point.total && <p className="m-0 text-sm text-muted-foreground tabular-nums">จากยอด {formatMoney(point.total)} บาท</p>}</div>
    {point.invoices.map(invoice => <OpenLink key={invoice.id} href={`/sales/documents/${invoice.id}`} title="เปิดใบแจ้งชำระ"
      detail={<><span>{invoice.number ?? "ไม่มีเลขที่"}</span>{invoice.dueDate && <span className="whitespace-normal!">ครบกำหนด <span className="whitespace-nowrap">{formatDate(invoice.dueDate)}</span></span>}</>} />)}
    {point.note && <p className="m-0 text-sm text-muted-foreground">{point.note}</p>}
    <div className="flex flex-wrap gap-2 empty:hidden">
      <TaskButton caseId={caseId} task={point.receive}>รับเงิน</TaskButton>
      <TaskButton caseId={caseId} task={point.issue}>ออกใบแจ้งชำระ</TaskButton>
      {point.extra.map(task => <TaskButton key={task.name} caseId={caseId} task={task}>{task.label}</TaskButton>)}
    </div>
  </div>;
}

/** Invoices the customer has not paid in full, one box each. */
export function WaitingInvoices({ caseId, points, tasks }: { caseId: string; points: CollectionPoint[]; tasks: Task[] }) {
  return points.flatMap(point => point.invoices.map(invoice => <div key={invoice.id} className="flex flex-wrap items-center justify-between gap-4 rounded-lg bg-warn-tint p-4">
    <div className="grid gap-1"><p className="m-0 font-semibold">{invoice.label}</p>
      <p className={amountClass}>ค้าง {formatMoney(invoice.outstanding)} บาท</p>
      <p className="m-0 text-sm text-muted-foreground">ใบแจ้งชำระ {invoice.number ?? "ไม่มีเลขที่"}{invoice.dueDate && ` ครบกำหนด ${formatDate(invoice.dueDate)}`}</p></div>
    <div className="flex flex-wrap gap-2">
      <TaskButton caseId={caseId} task={point.receive}>รับเงิน</TaskButton>
      <Link className={buttonClass} href={`/sales/documents/${invoice.id}`} prefetch={false}>เปิดใบแจ้งชำระ</Link>
      <TaskButton caseId={caseId} task={findTask(tasks, "cancel-invoice", invoice.id)}>ยกเลิกใบนี้</TaskButton>
    </div>
  </div>));
}
