import Link from "next/link";
import type { FinancialDetail } from "@/lib/sales/financial-models";
import { formatDate } from "@/lib/sales/date";
import { formatMoney } from "@/lib/sales/money";
import { findTask, taskHref, type Task } from "@/lib/sales/tasks";
import { WorkCard, WorkTable } from "@/components/work-card";

/** Every receipt of the project, newest first as the finance read returns them, with the way to correct one. */
export function ReceiptTable({ caseId, finance, tasks }: { caseId: string; finance: FinancialDetail; tasks: Task[] }) {
  const receipts = finance.documents.filter(doc => doc.kind === "receipt");
  return <WorkCard id="receipts" title={`ประวัติใบเสร็จรับเงิน (${receipts.length})`}>
    {!receipts.length ? <p className="text-sm text-muted-foreground">ยังไม่มีใบเสร็จ</p>
      : <WorkTable label="ประวัติใบเสร็จรับเงิน" head={<><th scope="col">ใบเสร็จ</th><th scope="col">วันที่</th><th scope="col" data-amount>ยอด</th><th scope="col"><span className="sr-only">ทำต่อ</span></th></>}>
        {receipts.map(doc => { const fix = findTask(tasks, "fix-receipt", doc.id); return <tr key={doc.id}>
          <th scope="row"><Link className="font-semibold text-primary" href={`/sales/documents/${doc.id}`} prefetch={false}>{doc.number ?? "ใบเสร็จรับเงิน"}</Link>{doc.state === "cancelled" && <small className="text-danger-ink!">ยกเลิกแล้ว</small>}</th>
          <td className="whitespace-nowrap">{formatDate(doc.document_date)}</td>
          <td data-amount className="font-semibold">{doc.amount_cents ? formatMoney(doc.amount_cents) : "ยังไม่ระบุยอด"}</td>
          <td className="text-end!">{fix && <Link className="font-semibold text-primary" href={taskHref(caseId, fix.name, fix.row)} prefetch={false}>แก้ไขใบเสร็จ</Link>}</td>
        </tr>; })}</WorkTable>}
  </WorkCard>;
}
