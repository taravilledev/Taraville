import type { CaseTab } from "./case-progress";
import type { TaskName } from "./tasks";

export const bkpCaseTabs = ["overview", "design", "quotation", "contract", "money"] as const;

const legacyFlowTabs: Record<string, CaseTab> = { intake: "overview", design: "design", fees: "money", quotation: "quotation", contract: "contract" };

export function resolveCaseTab(tabs: readonly CaseTab[], tab?: string, flow?: string): CaseTab {
  const requested = tab === "overview" && flow && tabs.includes("quotation") && Object.hasOwn(legacyFlowTabs, flow) ? legacyFlowTabs[flow] : tab;
  return tabs.find(item => item === requested) ?? "overview";
}

export function taskReturnTab(name: TaskName, isBkp: boolean, isDesignPayment = false): CaseTab {
  void isDesignPayment;
  switch (name) {
    case "design": return "design";
    // ADR 0058: design-fee billing lives on the ออกแบบ stage (board ProjectDesign), not under รับชำระ.
    case "issue-design-invoice": case "prepare-design-payment": case "cancel-design-invoice": return "design";
    case "confirm-payment": case "withdraw-payment": return "money";
    case "prepare-payment": case "prepare-instalment": case "fix-receipt": case "issue-invoice": case "cancel-invoice":
    case "issue-booking-invoice": case "issue-transfer-invoice": case "receive-transfer-day":
    case "request-refund": case "decide-refund": case "pay-refund": return "money";
    case "add-down-payment": case "transfer-amount": case "receive-down-payment": case "merge-down-payments": case "restore-down-payments": return "money";
    case "booking-summary": case "reserve": case "sign-property-contract": return "documents";
    case "acceptance": return isBkp ? "money" : "overview";
    case "issue-quotation": case "accept-quotation": return isBkp ? "quotation" : "overview";
    case "prepare-contract": case "edit-contract": case "lock-contract": case "unlock-contract":
    case "sign-contract": case "contract-addendum": case "amend": return isBkp ? "contract" : "overview";
    default: return "overview";
  }
}
