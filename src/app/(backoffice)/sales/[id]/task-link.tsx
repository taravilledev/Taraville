import Link from "next/link";
import type { ReactNode } from "react";
import type { AgreementDetail } from "@/lib/sales/agreement-models";
import type { FinancialDetail } from "@/lib/sales/financial-models";
import type { SalesCase } from "@/lib/sales/models";
import type { Refund } from "@/lib/sales/refund-models";
import type { Reservation } from "@/lib/sales/reservation-models";
import { findTask, taskHref, type Task, type TaskName } from "@/lib/sales/tasks";
import { buttonVariants } from "@/components/ui/button";

export type Closeout = { document_id: string; retained_cents: string; received_cents: string; remaining_cents: string; refund_due_cents: string } | null;
/** What every tab of a project reads. */
export type SummaryData = {
  sale: SalesCase; finance: FinancialDetail | null; agreement: AgreementDetail | null; refunds: Refund[]; closeout: Closeout; tasks: Task[]; reservation?: Reservation | null;
  summary?: { net: string | null; received: string; outstanding: string | null } | null;
  work: { id: string; position: number; progress_percent: number | null; accepted: boolean }[];
};

/** A link to a task, shown only when the registry says the reader may open it. */
export function TaskLink({ data, name, row, children, variant = "outline" }: { data: SummaryData; name: TaskName; row?: string; children?: ReactNode; variant?: "default" | "outline" }) {
  const task = findTask(data.tasks, name, row);
  if (!task) return null;
  return <Link className={buttonVariants({ variant, size: "auto" })} href={taskHref(data.sale.id, name, row)} prefetch={false}>{children ?? task.label}</Link>;
}
