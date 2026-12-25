import type { ReactNode } from "react";
import type { ContractDraft, ContractRow } from "@/lib/sales/contract-draft";
import type { ContractPaper } from "@/lib/sales/contract-paper";

export type ContractField = keyof ContractDraft["customer"] | Exclude<keyof ContractPaper, "schema_version" | "extra_clauses" | "payment_due_days"> | Exclude<keyof ContractRow, "id"> | "start_date" | "clause";
/** The editor fills every value of the printed contract through this, so the two cannot drift apart (ADR 0096). */
export type ContractEdit = {
  /** `at` is the instalment or the clause. */
  place: (name: ContractField, at?: number) => ReactNode;
  /** A value typed elsewhere on the contract and printed again. */
  again: (name: ContractField, shown: ReactNode, at?: number) => ReactNode;
  add: (list: "rows" | "clauses") => ReactNode;
  removeRow: (at: number) => ReactNode;
};
