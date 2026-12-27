import { bkpWorkflow } from "@/lib/sales/bkp-workflow";
import { collectionSummary } from "@/lib/sales/finance-collection";
import { isFreeDesign, nextDesignPayment } from "@/lib/sales/design-fees";
import type { FinancialDetail } from "@/lib/sales/financial-models";
import type { AgreementDetail } from "@/lib/sales/agreement-models";

/** Note under the "ออกแบบ" stage: paid design-fee instalments, same net received total as designOwed(). */
export function designFeeNote(finance: FinancialDetail, agreement: AgreementDetail): string {
  if (!finance.design_plan) return "ยังไม่กำหนดแพ็กเกจ";
  // Older contracts carry the fee in the house price, so its instalments are never collected.
  if (collectionSummary(finance, agreement).isDesignIncluded) return "รวมในราคาสัญญา";
  const instalments = finance.design_plan.instalments;
  if (isFreeDesign(instalments)) return "ออกแบบฟรี";
  const count = instalments.filter(amount => amount !== "0").length;
  const next = nextDesignPayment(instalments, bkpWorkflow(finance, agreement).received);
  const paid = next ? instalments.slice(0, next.position - 1).filter(amount => amount !== "0").length : count;
  return `ค่าแบบ ${paid}/${count} งวด`;
}
