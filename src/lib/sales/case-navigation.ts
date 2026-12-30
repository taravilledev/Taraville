import type { CaseTab } from "./case-progress";
import type { SalesCase } from "./models";
import type { TaskName } from "./tasks";

export const bkpCaseTabs = ["overview", "design", "quotation", "contract", "money", "handover"] as const;
const taravilleStageTabs = ["overview", "summary", "booking", "sale-contract", "down", "transfer"] as const;
/** The tab each stage opens, in the order of `projectSteps` (ADR 0095). */
export const stageTabs: Record<SalesCase["brand"], readonly CaseTab[]> = { BAAN_KUNAPAP: bkpCaseTabs, TARAVILLE: taravilleStageTabs };
/** Every tab of a project: its stages, then the money of all stages (Taraville, ADR 0091) and the papers. */
export const caseTabs: Record<SalesCase["brand"], readonly CaseTab[]> = {
  BAAN_KUNAPAP: [...bkpCaseTabs, "documents"], TARAVILLE: [...taravilleStageTabs, "money", "documents"],
};

/** Taraville cards that had one shared tab before each stage got its own; links kept from then still name the old place. */
export const movedCards: Record<string, CaseTab> = {
  summary: "summary", booking: "booking", "sale-contract": "sale-contract", "down-payments": "down", "down-plan": "down", transfer: "transfer",
};

const legacyFlowTabs: Record<string, CaseTab> = { intake: "overview", design: "design", fees: "money", quotation: "quotation", contract: "contract" };

export function resolveCaseTab(tabs: readonly CaseTab[], tab?: string, flow?: string): CaseTab {
  const requested = tab === "overview" && flow && tabs.includes("quotation") && Object.hasOwn(legacyFlowTabs, flow) ? legacyFlowTabs[flow] : tab;
  return tabs.find(item => item === requested) ?? "overview";
}

export function taskReturnTab(name: TaskName, isBkp: boolean): CaseTab {
  switch (name) {
    case "design": return "design";
    // ADR 0058: design-fee billing lives on the ออกแบบ stage (board ProjectDesign), not under รับชำระ.
    case "issue-design-invoice": case "prepare-design-payment": case "cancel-design-invoice": return "design";
    case "confirm-payment": case "withdraw-payment": return "money";
    case "prepare-payment": case "prepare-instalment": case "fix-receipt": case "issue-invoice": case "cancel-invoice":
    case "issue-billing-note": case "cancel-billing-note":
    case "request-refund": case "decide-refund": case "pay-refund": return "money";
    case "booking-summary": return "summary";
    case "reserve": case "issue-booking-invoice": return "booking";
    case "sign-property-contract": return "sale-contract";
    case "add-down-payment": case "receive-down-payment": case "merge-down-payments": case "restore-down-payments": return "down";
    case "transfer-amount": case "issue-transfer-invoice": case "receive-transfer-day": return "transfer";
    case "record-handover": case "complete-case": return isBkp ? "handover" : "transfer";
    case "acceptance": return isBkp ? "money" : "overview";
    case "issue-quotation": case "accept-quotation": return isBkp ? "quotation" : "overview";
    case "prepare-contract": case "edit-contract": case "lock-contract": case "unlock-contract":
    case "sign-contract": case "contract-addendum": case "amend": return isBkp ? "contract" : "overview";
    default: return "overview";
  }
}
