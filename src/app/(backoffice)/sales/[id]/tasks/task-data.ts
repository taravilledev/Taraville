import type { SalesCase } from "@/lib/sales/models";
import type { FinancialDetail, SavedDocument } from "@/lib/sales/financial-models";
import type { AgreementDetail } from "@/lib/sales/agreement-models";
import type { Reservation } from "@/lib/sales/reservation-models";
import type { Refund } from "@/lib/sales/refund-models";
import type { Task } from "@/lib/sales/tasks";
import type { Settlement } from "../../documents/[id]/settlement-paper";

/** What a task view receives. Finance reads are null for readers without financial access. */
export type TaskData = {
  sale: SalesCase; finance: FinancialDetail | null; agreement: AgreementDetail | null; staffId: string; isExecutive?: boolean;
  reservation: Reservation | null; refunds: Refund[];
  contractTemplate?: { contract_text: string; contract_text_approved?: boolean; contractor_name?: string; contractor_address?: string; is_synthetic?: boolean };
  canMergeDown?: boolean; // unpaid down payments can still move into the transfer day
  saved?: SavedDocument; // the document this task corrects, replaces or stands on
  settlement?: Settlement; // the transfer-day summary in force, when the task replaces it
  tasks?: Task[]; // what this person may do now, for a task that opens others over itself
  owners: { id: string; full_name: string }[]; row?: string;
  work?: { id: string; requires_acceptance_date?: boolean }[];
};
export const idOf = (sale: SalesCase, id = sale.id, version = sale.version) => ({ id, version, requestId: crypto.randomUUID(),
  ...(sale.brand === "BAAN_KUNAPAP" && sale.can_finance ? { returnTab: "money" as const } : {}) });
