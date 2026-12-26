import type { ComponentProps } from "react";
import type { SalesCase } from "@/lib/sales/models";
import { ReceiptPaper } from "../../documents/[id]/receipt-paper";
import { TaravilleReceiptPaper } from "../../documents/[id]/taraville-receipt-paper";

export type PaperBrand = SalesCase["brand"];
/** The receipt or invoice of the company the project belongs to. Each paper takes what it prints and leaves the rest. */
export function MoneyPaper({ brand, ...paper }: { brand: PaperBrand } & ComponentProps<typeof ReceiptPaper> & ComponentProps<typeof TaravilleReceiptPaper>) {
  return brand === "TARAVILLE" ? <TaravilleReceiptPaper {...paper} /> : <ReceiptPaper {...paper} />;
}
