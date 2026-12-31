import { AddDownPaymentTask, MergeDownPaymentsTask, IssueTransferInvoiceTask, ReceiveDownPaymentTask, ReceiveTransferDayTask, RestoreDownPaymentsTask, TransferAmountTask } from "./transfer-tasks";
import type { ComponentType, ReactNode } from "react";
import { stageTabs } from "@/lib/sales/case-navigation";
import { taskTab } from "@/lib/sales/collection-points";
import { projectSteps } from "@/lib/sales/case-progress";
import { taskLabel, type Task, type TaskName } from "@/lib/sales/tasks";
import type { TaskData } from "./task-data";
import { AssignTask, CompleteCaseTask, EditCaseTask, RecordHandoverTask } from "./case-tasks";
import { AcceptQuotationTask, DesignTask, IssueQuotationTask, PrepareContractTask, SignContractTask, LockContractTask, UnlockContractTask, ContractAddendumTask } from "./document-tasks";
import { ReservePaperTask, SummaryPaperTask } from "./booking-paper-tasks";
import { PropertyContractTask } from "./property-contract-task";
import { AcceptanceTask, CancelInvoiceTask, FixReceiptTask, IssueBookingInvoiceTask, IssueInvoiceTask, PrepareInstalmentTask, PreparePaymentTask } from "./money-tasks";
import { CancelBillingNoteTask, IssueBillingNoteTask } from "./billing-note-tasks";
import { AmendTask, CloseTask } from "./exception-tasks";
import { ChangeUnitPage, DecideRefundPage, EditContactPage, PayRefundPage, ReleasePage, RequestRefundPage, WithdrawPaymentPage } from "./side-pages";

import { IssueDesignInvoiceTask, PrepareDesignPaymentTask, CancelDesignInvoiceTask } from "./design-billing-tasks";
import { ConfirmPaymentTask } from "./confirm-payment-task";
import { usesFocusedTaskHeader, TaskHeader } from "./task-header";
import { TaskBody } from "./task-body";
import { panelClass } from "@/components/panel";
import { BackLink } from "@/components/back-link";

const views: Record<TaskName, ComponentType<TaskData>> = {
  "issue-design-invoice": IssueDesignInvoiceTask, "prepare-design-payment": PrepareDesignPaymentTask, "cancel-design-invoice": CancelDesignInvoiceTask,
  "edit-case": EditCaseTask, "edit-contact": EditContactPage, reserve: ReservePaperTask, assign: AssignTask, "record-handover": RecordHandoverTask, "add-down-payment": AddDownPaymentTask, "transfer-amount": TransferAmountTask,
  "receive-down-payment": ReceiveDownPaymentTask, "merge-down-payments": MergeDownPaymentsTask, "restore-down-payments": RestoreDownPaymentsTask, "complete-case": CompleteCaseTask,
  design: DesignTask, "issue-quotation": IssueQuotationTask, "accept-quotation": AcceptQuotationTask, "prepare-contract": PrepareContractTask,
  "contract-addendum": ContractAddendumTask,
  "edit-contract": PrepareContractTask, "lock-contract": LockContractTask, "unlock-contract": UnlockContractTask,
  "sign-contract": SignContractTask, "booking-summary": SummaryPaperTask, "sign-property-contract": PropertyContractTask,
  "prepare-payment": PreparePaymentTask, "prepare-instalment": PrepareInstalmentTask, "withdraw-payment": WithdrawPaymentPage,
  "confirm-payment": ConfirmPaymentTask,
  "fix-receipt": FixReceiptTask, "issue-invoice": IssueInvoiceTask, "cancel-invoice": CancelInvoiceTask, "issue-booking-invoice": IssueBookingInvoiceTask,
  "issue-billing-note": IssueBillingNoteTask, "cancel-billing-note": CancelBillingNoteTask,
  "issue-transfer-invoice": IssueTransferInvoiceTask, "receive-transfer-day": ReceiveTransferDayTask, acceptance: AcceptanceTask,
  "change-unit": ChangeUnitPage, amend: AmendTask, close: CloseTask, release: ReleasePage,
  "request-refund": RequestRefundPage, "decide-refund": DecideRefundPage, "pay-refund": PayRefundPage,
};

/**
 * One task per view; `TaskBody` starts it afresh when the case or its money changed.
 * The sale contract saves in place and keeps what is typed over a fresh version by itself, so it has no version (ADR 0093).
 */
export function TaskView({ task, data, context }: { task: Task; data: TaskData; context?: ReactNode }) {
  const View = views[task.name];
  const isBkp = data.sale.brand === "BAAN_KUNAPAP";
  const visibleBackTab = data.sale.can_finance ? taskTab(task, data.sale, data.agreement?.instalments) : "overview";
  // Task pages name the stage they return to, with the project beside it.
  const stage = projectSteps(data.sale.brand)[stageTabs[data.sale.brand].indexOf(visibleBackTab)];
  const isStageBack = !!stage && visibleBackTab !== "overview";
  const backLabel = isStageBack ? stage : visibleBackTab === "money" ? "การเงิน" : "ภาพรวมโครงการ";
  const isFocused = usesFocusedTaskHeader(task.name, isBkp);
  const hasPaperBody = ["issue-quotation", "prepare-contract", "edit-contract", "lock-contract", "contract-addendum", "issue-invoice", "issue-booking-invoice", "issue-transfer-invoice", "receive-transfer-day", "prepare-instalment",
    "prepare-payment", "issue-design-invoice", "prepare-design-payment", "confirm-payment", "sign-property-contract", "booking-summary", "reserve", "transfer-amount", "receive-down-payment",
    "fix-receipt", "cancel-invoice", "cancel-design-invoice", "issue-billing-note", "cancel-billing-note", "withdraw-payment", "edit-contact", "amend", "close", "change-unit", "release", "request-refund", "decide-refund", "pay-refund"].includes(task.name);
  const versions = task.name === "sign-property-contract" ? "" : `${data.sale.version}:${data.finance?.version ?? 0}`;
  return <section className={isFocused ? "grid min-w-0 gap-4 [&_form_button[type=submit]]:ms-auto" : panelClass}>
    {isFocused && task.name !== "lock-contract" && <TaskHeader sale={data.sale} title={taskLabel(task.name, data.sale.brand)} backTab={visibleBackTab}
      backLabel={isStageBack ? `กลับขั้น${stage} · ${data.sale.code} · ${data.sale.customer_name}` : `กลับ${backLabel}`}
      phase={backLabel} hasContext={!isStageBack} />}
    {!isFocused && <>
      <p><BackLink href={`/sales/${data.sale.id}?tab=${visibleBackTab}`}>กลับ{backLabel}</BackLink></p>
      <h2>{taskLabel(task.name, data.sale.brand)}</h2>
    </>}
    {context}
    <TaskBody className={isFocused && !hasPaperBody ? panelClass : undefined} key={`${task.name}:${task.row ?? ""}`} version={versions}><View {...data} row={task.row} /></TaskBody>
  </section>;
}
