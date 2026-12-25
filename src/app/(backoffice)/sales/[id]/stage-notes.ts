import { designFeeNote } from "./design-fee-note";
import type { CaseTab } from "@/lib/sales/case-progress";
import type { AgreementDetail } from "@/lib/sales/agreement-models";
import type { FinancialDetail } from "@/lib/sales/financial-models";
import type { SalesCase } from "@/lib/sales/models";

/** The instalments paid, under the stages that are paid in instalments. */
export function stageNotes(brand: SalesCase["brand"], finance: FinancialDetail, agreement: AgreementDetail): Partial<Record<CaseTab, string>> {
  const isBkp = brand === "BAAN_KUNAPAP";
  const rows = agreement.instalments.filter(row => row.is_active && (isBkp || row.label.startsWith("เงินดาวน์")));
  const count = rows.length ? `${rows.filter(row => row.balance?.outstanding_cents === "0").length}/${rows.length} งวด` : undefined;
  return isBkp ? { design: finance.design_plan ? designFeeNote(finance, agreement) : undefined, money: count } : { down: count };
}
