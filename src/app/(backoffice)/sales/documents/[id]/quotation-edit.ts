import type { ReactNode } from "react";
import type { HouseKey, QuotationPaper, SpecRow } from "@/lib/sales/quotation-draft";

export type QuotationField = Exclude<keyof QuotationPaper, "schema_version"> | HouseKey | keyof SpecRow | "price" | "description" | "exclusion";
/** The editor fills every value of the printed quotation through this, so the two cannot drift apart (ADR 0096). */
export type QuotationEdit = {
  /** `at` is the row of a list. */
  place: (name: QuotationField, at?: number) => ReactNode;
  /** A value typed on an earlier page and printed again. */
  again: (name: QuotationField, shown: ReactNode) => ReactNode;
  add: (list: "specs" | "exclusions") => ReactNode;
};
