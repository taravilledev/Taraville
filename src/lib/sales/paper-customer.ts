import type { AgreementDetail } from "./agreement-models";
import type { CustomerSnapshot, SalesCase } from "./models";

export type PaperCustomer = { full_name: string; address?: string; phone?: string; salesperson?: string; tax_id?: string };

/** What a new edition starts with: the words of the last paper, unless the customer's record was corrected after it (ADR 0096 decision 10). */
export const latestOf = (onPaper: string | undefined, record: string | undefined, recordThen: string | undefined) =>
  record?.trim() && recordThen !== undefined && record.trim() !== recordThen.trim() ? record : onPaper;

/** What was corrected on the customer's record after this contract draft was saved. Older drafts never wrote to the record, so they stay as they are; a place left empty in the draft was left so on purpose. */
export function newerCustomer({ customer_snapshot: record }: Pick<SalesCase, "customer_snapshot">, draft?: AgreementDetail["documents"][number]): Partial<Pick<CustomerSnapshot, "full_name" | "phone" | "address">> {
  const then = draft?.customer_snapshot;
  if (!record || !then || !draft.payload.customer_recorded) return {};
  return Object.fromEntries((["full_name", "phone", "address"] as const).flatMap(key => record[key].trim() && then[key].trim() && record[key].trim() !== then[key].trim() ? [[key, record[key]]] : []));
}

/** The customer as a receipt or invoice made now prints them, the way `sales_new_document` writes it. A quality-house one carries the ID card number of the signed contract as the tax number. */
export function paperCustomer({ brand, customer_name, customer_snapshot: kept }: Pick<SalesCase, "brand" | "customer_name" | "customer_snapshot">, agreement?: Pick<AgreementDetail, "documents"> | null): PaperCustomer {
  const signed = brand === "BAAN_KUNAPAP" ? agreement?.documents.filter(doc => doc.kind === "contract" && doc.state === "signed").sort((a, b) => b.revision - a.revision)[0] : undefined;
  return { full_name: customer_name, address: kept?.address, phone: kept?.phone, salesperson: kept?.salesperson, tax_id: signed?.payload.contract_paper?.employer_national_id || undefined };
}
