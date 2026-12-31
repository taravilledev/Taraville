import type { Task } from "@/lib/sales/tasks";
import type { TaskData } from "./task-data";

/** The document a task corrects, replaces or stands on. Its page shows it, or starts from the amounts in it. */
export function savedDocumentId({ name, row }: Pick<Task, "name" | "row">, { finance, agreement, reservation }: Pick<TaskData, "finance" | "agreement" | "reservation">): string | null | undefined {
  switch (name) {
    case "fix-receipt": case "cancel-invoice": case "cancel-billing-note": return row;
    case "cancel-design-invoice": return finance?.design_bills.find(bill => bill.id === row)?.document_id;
    case "transfer-amount": return finance?.documents.find(doc => doc.kind === "settlement" && doc.state === "issued")?.id;
    case "change-unit": return agreement?.documents.find(doc => doc.kind === "contract" && doc.state === "signed")?.id ?? reservation?.booking_contract_id;
    case "release": return reservation?.booking_contract_id;
  }
}
