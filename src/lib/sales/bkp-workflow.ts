import type { FinancialDetail } from "./financial-models";
import type { AgreementDetail } from "./agreement-models";
import { hasPrice, liveContract } from "./document-rules";
import { moneyInHand } from "./money";

export const bkpFlowStages = [{ id: "intake" }, { id: "design" }, { id: "fees" }, { id: "quotation" }, { id: "contract" }] as const;
export type BkpFlowStage = typeof bkpFlowStages[number]["id"];
export const bkpOverviewStages = {
  intake: "เปิดโครงการ",
  design: "ออกแบบ",
  quotation: "ใบเสนอราคา",
  contract: "สัญญา",
  money: "รับชำระ",
} as const;

export function bkpOverviewStage(flow: ReturnType<typeof bkpWorkflow>): keyof typeof bkpOverviewStages {
  if (flow.contract?.state === "signed") return "money";
  return flow.current === "fees" ? "design" : flow.current;
}

export function bkpWorkflow(finance: FinancialDetail, agreement: AgreementDetail, requested?: string) {
  const quotations = agreement.documents.filter(doc => doc.kind === "quotation" && doc.state !== "cancelled");
  const contract = liveContract(agreement.documents);
  const hasAccepted = quotations.some(doc => doc.state === "accepted" && hasPrice(doc.payload));
  const received = moneyInHand(finance.payments.filter(payment => payment.kind === "design_fee"));
  const feesPaid = !!finance.design_plan && BigInt(received) >= BigInt(finance.design_plan.total_cents);
  const current: BkpFlowStage = contract || hasAccepted ? "contract" : quotations.length || feesPaid ? "quotation" : finance.design_plan ? "fees" : "design";
  const selected = bkpFlowStages.find(stage => stage.id === requested)?.id ?? current;
  const done: Record<BkpFlowStage, boolean> = { intake: true, design: !!finance.design_plan, fees: feesPaid, quotation: hasAccepted,
    contract: contract?.state === "signed" && agreement.is_settled };
  return { selected, current, done, received, contract, quotations };
}
