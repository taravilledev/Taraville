// Registry of the one-task-per-view pages at /sales/[id]?task=<name>[&row=<id>].
// Pure on purpose: the next step, the task lists and the page guard all read this one function.
import type { DesignFacts } from "./case-progress";
export const taskLabels = {
  "edit-case": "แก้ข้อมูลการขาย", "edit-contact": "แก้ที่อยู่และเบอร์โทรลูกค้า", reserve: "ทำสัญญาจอง", design: "กำหนดค่าออกแบบ",
  "issue-quotation": "ออกใบเสนอราคา", "accept-quotation": "บันทึกลูกค้ายอมรับใบเสนอราคา", "prepare-contract": "เตรียมสัญญาสำหรับลงนาม",
  "sign-contract": "บันทึกลงนามสัญญา", "booking-summary": "บันทึกสรุปการจอง", "sign-property-contract": "ทำสัญญาจะซื้อจะขาย",
  "contract-addendum": "เพิ่มข้อตกลงแนบท้ายสัญญา",
  "edit-contract": "แก้ร่างสัญญา", "lock-contract": "ล็อกสัญญาเพื่อเซ็น", "unlock-contract": "ปลดล็อกเพื่อแก้ร่าง",
  "prepare-payment": "บันทึกเงินเข้า", "prepare-instalment": "บันทึกเงินเข้างวดนี้", "withdraw-payment": "ถอนรายการรับเงิน",
  "confirm-payment": "ตรวจใบเสร็จและยืนยันรับเงิน",
  "issue-design-invoice": "ออกใบแจ้งชำระค่าออกแบบ", "prepare-design-payment": "บันทึกเงินเข้าค่าออกแบบ", "cancel-design-invoice": "ยกเลิกใบแจ้งชำระค่าออกแบบ",
  "fix-receipt": "แก้ไขใบเสร็จ", "issue-invoice": "ออกใบแจ้งชำระ", "cancel-invoice": "ยกเลิกใบแจ้งชำระ",
  "issue-billing-note": "ออกใบวางบิลงานเพิ่ม", "cancel-billing-note": "ยกเลิกใบวางบิลงานเพิ่ม",
  "issue-booking-invoice": "ออกใบแจ้งชำระเงินจอง", "issue-transfer-invoice": "ออกใบแจ้งชำระวันโอน", "receive-transfer-day": "รับเงินวันโอน", acceptance: "บันทึกผลตรวจรับงาน",
  "change-unit": "เปลี่ยนแปลงที่จอง", amend: "บันทึกข้อตกลงแก้ไขสัญญา", close: "บันทึกข้อตกลงปิดงาน", release: "ปล่อยแปลงหลังปิดงาน",
  "record-handover": "บันทึกวันโอนและส่งมอบ", "add-down-payment": "เพิ่มงวดดาวน์", "transfer-amount": "คิดยอดวันโอน",
  "receive-down-payment": "รับเงินดาวน์", "merge-down-payments": "ลูกค้าพร้อมโอน", "restore-down-payments": "กลับไปผ่อนดาวน์ต่อ", "complete-case": "ปิดโครงการ",
  assign: "เปลี่ยนผู้รับผิดชอบ", "request-refund": "ขอคืนเงิน", "decide-refund": "พิจารณาคำขอคืนเงิน", "pay-refund": "บันทึกจ่ายคืนเงินจริง",
} as const;
export type TaskName = keyof typeof taskLabels;
// ADR 0087: for Taraville the close task is the one-step cancel.
export const taskLabel = (name: TaskName, brand: "BAAN_KUNAPAP" | "TARAVILLE") => name === "close" && brand === "TARAVILLE" ? "ยกเลิกการจอง/สัญญา"
  : name === "record-handover" && brand === "BAAN_KUNAPAP" ? "บันทึกวันส่งมอบบ้าน" : taskLabels[name];
export const taskNames = Object.keys(taskLabels) as TaskName[];
export type Task = { name: TaskName; row?: string; label: string; group: "main" | "exception" };

export type TaskContext = {
  brand: "BAAN_KUNAPAP" | "TARAVILLE"; status: "draft" | "reserved" | "contracted" | "completed" | "cancelled";
  can: Record<string, boolean>; canAssign: boolean; hasNetPrice: boolean;
  isSettled: boolean; hasHandover: boolean; canComplete: boolean; // ADR 0076
  isWorkAccepted: boolean; // ADR 0097: no BKP stage is still waiting to be accepted
  design: { canChange: boolean; amounts?: string[]; legacyReceived?: string; legacyLocked?: boolean; bills?: {
    id: string; position: number; state: string; pendingId: string | null; received: string; hasConfirmed?: boolean;
  }[] };
  // ADR 0087 phase 3: the balance and transfer charges are unbilled and nothing was transferred yet.
  isBalanceOpen: boolean; hasSettlement: boolean; hasTransferDate: boolean;
  // ADR 0090: down payments still owed, and whether the unpaid ones already moved into the balance.
  hasUnpaidDown: boolean; isDownPlanClosed: boolean;
  canReserve: boolean; hasBookingContract: boolean; isBookingPaid: boolean; hasRefundable: boolean; plotHeld: boolean; unitOptions: number;
  pendingPaymentIds: string[]; receipts: { id: string; state: string }[];
  quotations: { id: string; state: string; hasPrice?: boolean }[];
  contracts: { id: string; state: string; hasSeparateDesignFee?: boolean }[];
  instalments: { id: string; needsAcceptance: boolean; accepted: boolean; hasInvoice: boolean; canReceive: boolean; isTransferDay?: boolean }[];
  hasOpenBookingInvoice?: boolean; hasOpenTransferInvoice?: boolean; owesTransferDay?: boolean; cancellableInvoiceIds?: string[]; // ADR 0091
  isBillingNoteReady?: boolean; billingNoteIds?: string[]; // TV-1: signed, company and accounts set up; and the notes still in force
  workAcceptance: { id: string; accepted: boolean }[]; // acceptance rows for users without financial access
  refunds: { id: string; state: string; isMine: boolean }[];
};

type DesignBill = NonNullable<TaskContext["design"]["bills"]>[number];
const issuedDesignBill = (ctx: TaskContext, position: number) => ctx.design.bills?.find(item => item.position === position && item.state === "issued");
const isOpenDesignBill = (bill: DesignBill) => !bill.pendingId && !bill.hasConfirmed && bill.received === "0";

/** BKP design fees are collected before the contract, or after it only when the signed contract keeps them separate (ADR 0046). */
export function canCollectDesign(ctx: Pick<TaskContext, "status" | "contracts" | "design">) {
  const preContract = ctx.status === "draft" || ctx.status === "reserved";
  const signed = ctx.contracts.filter(item => item.state === "signed");
  const allowed = signed.length
    ? signed.every(item => item.hasSeparateDesignFee === true) && (preContract || ctx.status === "contracted" || ctx.status === "completed")
    : preContract;
  return allowed && !ctx.design.legacyLocked && BigInt(ctx.design.legacyReceived ?? "0") === BigInt(0);
}

/** The design-fee facts nextStep() walks (ADR 0058), from the same guard the task pages use. */
export function designFacts(ctx: TaskContext, flow: { feesPaid: boolean; hasQuotation: boolean }): DesignFacts {
  return { ...flow, canCollect: canCollectDesign(ctx), instalments: (ctx.design.amounts ?? []).map((amount, index) => {
    const bill = issuedDesignBill(ctx, index + 1);
    return { amount, bill: !bill ? "none" : isOpenDesignBill(bill) ? "open" : "settled", billId: bill?.id };
  }) };
}

/** Whether this person may work on the sale contract of this case, ready to sign or not. */
export const isContractOpen = (ctx: Pick<TaskContext, "brand" | "status" | "can">) => ctx.brand === "TARAVILLE" && ctx.status === "reserved" && !!ctx.can["contract.sign"];

export function availableTasks(ctx: TaskContext): Task[] {
  const { can, status, brand } = ctx;
  const out: Task[] = [];
  const add = (name: TaskName, row?: string, group: Task["group"] = "main") => out.push({ name, row, label: taskLabel(name, brand), group });
  const prepare = can["financial.prepare"]; const preContract = status === "draft" || status === "reserved";
  if (prepare && preContract) add("edit-case");
  if (prepare && (status === "contracted" || status === "completed")) add("edit-contact");
  if (brand === "BAAN_KUNAPAP") {
    if ((status === "contracted" || status === "completed") && can["financial.view"] && can["contract.amend"])
      for (const doc of ctx.contracts.filter(item => item.state === "signed")) add("contract-addendum", doc.id);
    const hasContract = ctx.contracts.some(item => ["draft", "awaiting_signature", "signed"].includes(item.state));
    const hasLockedContract = ctx.contracts.some(item => ["awaiting_signature", "signed"].includes(item.state));
    if (prepare && ctx.design.canChange) add("design");
    if (canCollectDesign(ctx)) {
      for (const [index, amount] of (ctx.design.amounts ?? []).entries()) {
        const bill = issuedDesignBill(ctx, index + 1);
        if (BigInt(amount) > BigInt(0) && !bill && can["billing.issue"]) add("issue-design-invoice", String(index + 1));
        if (bill && isOpenDesignBill(bill)) {
          if (prepare) add("prepare-design-payment", bill.id);
          if (can["billing.issue"]) add("cancel-design-invoice", bill.id);
        }
      }
    }
    if (prepare && preContract && !hasLockedContract) add("issue-quotation");
    if (prepare && preContract) for (const doc of ctx.quotations.filter(item => item.state === "offered" && item.hasPrice !== false)) add("accept-quotation", doc.id);
    if (prepare && preContract && !hasContract && ctx.quotations.some(item => item.state === "accepted" && item.hasPrice !== false)) add("prepare-contract");
    if (prepare && preContract) for (const doc of ctx.contracts) {
      if (doc.state === "draft") { add("edit-contract", doc.id); add("lock-contract", doc.id); }
      if (doc.state === "awaiting_signature") add("unlock-contract", doc.id);
    }
    if (can["contract.sign"] && preContract) for (const doc of ctx.contracts.filter(item => item.state === "awaiting_signature")) add("sign-contract", doc.id);
  } else {
    if (prepare && ctx.hasNetPrice && preContract) add("booking-summary");
    if (prepare && preContract && ctx.canReserve && !ctx.hasBookingContract) add("reserve");
    if (isContractOpen(ctx) && ctx.hasBookingContract && ctx.isBookingPaid) add("sign-property-contract");
  }
  // ADR 0076, 0097: dates stay editable until an executive closes the project; closing needs full payment and a handover date.
  // The database also asks for the right to see money.
  if (status === "contracted" && can["contract.sign"] && can["financial.view"] && (brand === "TARAVILLE" || ctx.isWorkAccepted)) add("record-handover");
  if (brand === "TARAVILLE" && status === "contracted" && can["contract.amend"] && ctx.isBalanceOpen) {
    add("transfer-amount");
    if (!ctx.hasSettlement && !ctx.isDownPlanClosed) add("add-down-payment");
    // ADR 0090: what is unpaid moves into the balance, and back, until the balance is billed.
    if (ctx.hasUnpaidDown) add("merge-down-payments");
    if (ctx.isDownPlanClosed) add("restore-down-payments");
  }
  if (status === "contracted" && ctx.canComplete && ctx.isSettled && ctx.hasHandover) add("complete-case");
  // The database refuses money on a cancelled case. A closed case is fully paid, but correcting a receipt can reopen an instalment.
  if (prepare && status !== "cancelled" && status !== "completed") add("prepare-payment");
  if (prepare && status !== "cancelled") for (const row of ctx.instalments.filter(item => item.canReceive)) add("prepare-instalment", row.id);
  if (prepare && brand === "TARAVILLE" && (status === "contracted" || status === "completed") && ctx.hasUnpaidDown) add("receive-down-payment");
  // ADR 0091: the transfer day is one amount and one invoice; the booking has its own.
  if (prepare && ctx.owesTransferDay) add("receive-transfer-day");
  if (can["billing.issue"]) {
    if (status === "contracted" && ctx.owesTransferDay && !ctx.hasOpenTransferInvoice) add("issue-transfer-invoice");
    if (brand === "TARAVILLE" && status === "reserved" && ctx.hasBookingContract && !ctx.isBookingPaid && !ctx.hasOpenBookingInvoice) add("issue-booking-invoice");
    for (const id of ctx.cancellableInvoiceIds ?? []) add("cancel-invoice", id);
  }
  // TV-1: work outside the contract. A note can be cancelled whatever became of the project.
  if (brand === "BAAN_KUNAPAP" && can["billing.issue"] && can["financial.view"]) {
    if (ctx.isBillingNoteReady) add("issue-billing-note");
    for (const id of ctx.billingNoteIds ?? []) add("cancel-billing-note", id);
  }
  if (prepare) for (const id of ctx.pendingPaymentIds) add("withdraw-payment", id);
  if (can["financial.confirm"] && can["receipt.issue"]) for (const id of ctx.pendingPaymentIds) add("confirm-payment", id);
  const canCorrectPayment = ["financial.prepare", "financial.confirm", "receipt.cancel", "receipt.issue"].every(key => can[key]);
  for (const doc of ctx.receipts) {
    if ((can["receipt.cancel"] && (doc.state === "issued" || can["receipt.issue"])) || (doc.state === "issued" && canCorrectPayment)) add("fix-receipt", doc.id);
  }
  if (status === "contracted") {
    for (const row of ctx.instalments) {
      if (can["billing.issue"] && !row.hasInvoice && !row.isTransferDay && (!row.needsAcceptance || row.accepted)) add("issue-invoice", row.id);
      if (can["acceptance.record"] && row.needsAcceptance && !row.accepted) add("acceptance", row.id);
    }
    for (const row of ctx.workAcceptance) if (can["acceptance.record"] && !row.accepted) add("acceptance", row.id);
  }
  // The house is the customer's once the transfer is recorded: the plot, the plan and the sale itself stay as they were.
  const isTransferred = brand === "TARAVILLE" && ctx.hasTransferDate;
  const canAmend = status === "contracted" && can["contract.amend"] && ctx.instalments.length > 0 && !isTransferred;
  const canClose = status !== "cancelled" && can["contract.cancel"] && !isTransferred;
  if (ctx.unitOptions > 0 && ((status === "reserved" && prepare) || (status === "contracted" && can["contract.amend"] && !isTransferred))) add("change-unit", undefined, "exception");
  if (canAmend) add("amend", undefined, "exception");
  if (canClose) add("close", undefined, "exception");
  if (ctx.plotHeld && status === "cancelled" && can["contract.cancel"]) add("release", undefined, "exception");
  if (ctx.canAssign) add("assign", undefined, "exception");
  if (can["refund.request"] && ctx.hasRefundable) add("request-refund", undefined, "exception");
  for (const refund of ctx.refunds) {
    if (refund.state === "pending" && ((refund.isMine && can["refund.request"]) || (!refund.isMine && can["refund.approve"]))) add("decide-refund", refund.id);
    if (refund.state === "approved" && can["refund.pay"]) add("pay-refund", refund.id);
  }
  return out;
}

export const findTask = (tasks: Task[], name: string | undefined, row: string | undefined) =>
  tasks.find(task => task.name === name && task.row === row);
export const taskHref = (caseId: string, name: TaskName, row?: string) =>
  `/sales/${caseId}?task=${name}${row ? `&row=${row}` : ""}`;
