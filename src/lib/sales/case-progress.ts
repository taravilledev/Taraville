import type { SalesCase } from "./models";
import type { TaskName } from "./tasks";

export type CaseTab = "overview" | "design" | "quotation" | "contract" | "documents" | "money" | "handover"
  // Taraville has a tab per stage too (ADR 0095).
  | "summary" | "booking" | "sale-contract" | "down" | "transfer";
export type NextStepInput = {
  brand: SalesCase["brand"]; status: SalesCase["status"]; can: Record<string, boolean>;
  // ADR 0087: the summary and reservation contract that match the current plot and price.
  hasNetPrice: boolean; hasSummary: boolean; hasBookingContract: boolean; isPlotTaken: boolean; isBookingPaid: boolean; isBookingDue: boolean; hasDesignPlan: boolean;
  pendingPayments: number; refundsToAct: number; plotHeld: boolean; isSettled: boolean;
  // ADR 0076, 0097: the house handover is recorded; the viewer may close the project (executives only).
  hasHandover: boolean; canComplete: boolean;
  // ADR 0087 phase 3: the plot is marked finished; the transfer-day amount is set.
  isHouseFinished: boolean; hasSettlement: boolean;
  quotations: { offered: number; accepted: number; offeredId?: string }; contract: "none" | "draft" | "awaiting" | "signed"; contractId?: string;
  instalment: { id?: string; label: string; needsAcceptance: boolean; accepted: boolean; hasInvoice: boolean; outstanding: boolean; isCreditCovered: boolean } | null;
  design?: DesignFacts;
};
// BKP design fee (ADR 0058). bill: "none" = no issued invoice, "open" = issued and nothing paid or pending, "settled" = anything else.
export type DesignFacts = {
  canCollect: boolean; feesPaid: boolean; hasQuotation: boolean;
  instalments: { amount: string; bill: "none" | "open" | "settled"; billId?: string }[];
};
export const designDeliveries = ["แบบแปลน", "3D", "ครบทุกรายการ"] as const;
export type NextStep = { title: string; hint?: string; tab: CaseTab; anchor?: string; allowed: boolean; kind?: "reserve" | "wait" | "done"; task?: TaskName; row?: string };

const refundKeys = ["refund.request", "refund.approve", "refund.pay"];

export type ProjectProgress = { steps: string[]; current: number; complete: boolean };
export const projectSteps = (brand: SalesCase["brand"]) => brand === "BAAN_KUNAPAP"
  ? ["เปิดโครงการ", "ออกแบบ", "ใบเสนอราคา", "สัญญา", "รับชำระ", "ส่งมอบบ้าน"]
  : ["เปิดโครงการ", "สรุปการจอง", "สัญญาจอง", "สัญญาจะซื้อจะขาย", "ผ่อนดาวน์", "โอนและส่งมอบ"];
export function projectProgress(input: NextStepInput): ProjectProgress | null {
  if (input.status === "cancelled") return null;
  // A project is only complete once an executive has closed it (ADR 0076, 0097); a paid-up one sits on its last stage, the handover.
  const isTaraville = input.brand === "TARAVILLE";
  const complete = input.status === "completed";
  const steps = projectSteps(input.brand);
  let current = complete || input.isSettled ? 5 : 4;
  // ADR 0091: money belongs to its own stage, so a signed sale sits where the next amount is owed.
  if (isTaraville && input.status === "contracted" && !input.isSettled && input.instalment)
    current = input.instalment.label.startsWith("เงินดาวน์") ? 4 : input.instalment.label === "เงินจอง" || input.instalment.label === "วันทำสัญญา" ? 3 : 5;
  if (!complete && input.status !== "contracted") {
    if (input.brand === "TARAVILLE") current = !input.hasSummary || !input.isBookingDue ? 1 : input.status === "draft" || !input.hasBookingContract || !input.isBookingPaid ? 2 : 3;
    // Same rule as bkpOverviewStage (ADR 0057): ใบเสนอราคา starts with a quotation or a fully paid design fee, not with the plan.
    else if (input.contract !== "none" || input.quotations.accepted > 0) current = 3;
    else current = input.design?.hasQuotation || input.design?.feesPaid || input.quotations.offered > 0 ? 2 : 1;
  }
  return { steps, current, complete };
}

/** The stage a closed project had reached, null while it runs. Closing ends the instalments, so a signed contract counts as the money stage. */
export function closedStage(input: NextStepInput): number | null {
  if (input.status !== "cancelled") return null;
  return projectProgress({ ...input, status: input.contract === "signed" ? "contracted" : "reserved", isSettled: false })!.current;
}

export function nextStep(input: NextStepInput): NextStep | null {
  const { can } = input;
  const step = (title: string, tab: CaseTab, needs: boolean, extra: Partial<NextStep> = {}): NextStep => ({ title, tab, allowed: needs, ...extra });
  if (input.pendingPayments > 0) {
    return step(`ยืนยันเงินเข้า ${input.pendingPayments} รายการ`, "money", can["financial.confirm"] && can["receipt.issue"], { anchor: "pending" });
  }
  if (input.refundsToAct > 0) {
    return step(`มีคำขอคืนเงิน ${input.refundsToAct} รายการที่ต้องดำเนินการ`, "money", refundKeys.some(key => can[key]), { anchor: "refunds" });
  }
  if (input.status === "cancelled") {
    return input.plotHeld ? step("ปล่อยแปลงหลังปิดงาน", "overview", can["contract.cancel"], { anchor: "release", task: "release" }) : null;
  }
  if (input.status === "completed") return { title: "ปิดโครงการแล้ว", tab: "overview", allowed: true, kind: "done" };
  if (input.status === "contracted" && input.isSettled) {
    if (input.brand === "BAAN_KUNAPAP" && !input.hasHandover)
      return step("บันทึกวันส่งมอบบ้าน", "handover", can["contract.sign"], { task: "record-handover", hint: "ตรวจรับงานและรับเงินตามสัญญาครบแล้ว บันทึกวันส่งมอบก่อน ผู้บริหารจึงปิดโครงการได้" });
    if (!input.hasHandover) {
      // kind "wait": nothing to press here and no right is missing; the plot is marked finished on its own page.
      if (!input.isHouseFinished) return step("รอบ้านสร้างเสร็จก่อนโอน", "transfer", false, { kind: "wait", hint: "ตั้งแปลงนี้เป็นบ้านสร้างเสร็จแล้วในหน้าโครงการและบ้าน/แปลง จึงบันทึกวันโอนได้" });
      return step("บันทึกวันโอนและส่งมอบ", "transfer", can["contract.sign"], { task: "record-handover" });
    }
    // kind "done": no button, no list action; the waiting note is only a message for people who cannot close.
    return input.canComplete ? step("ปิดโครงการ", "overview", true, { task: "complete-case", hint: "ปิดหลังส่งมอบและรับเงินตามสัญญาครบแล้ว ปิดแล้วเปิดกลับจากระบบไม่ได้" })
      : { title: "รอผู้บริหารปิดโครงการ", tab: "overview", allowed: true, kind: "done" };
  }
  if (input.status === "contracted") {
    const row = input.instalment;
    if (!row) return null;
    // The transfer-day amount changes the balance, so it is set before the balance is billed.
    if (input.brand === "TARAVILLE" && !input.hasSettlement && !row.hasInvoice && row.label === "ยอดคงเหลือ")
      return step("คิดยอดวันโอน", "transfer", can["contract.amend"], { task: "transfer-amount", hint: "ใส่ค่าใช้จ่ายวันโอนและส่วนต่างของแถม ก่อนออกใบแจ้งชำระยอดคงเหลือ" });
    // ADR 0090: down payments are received against the plan, whether or not the next one has a bill.
    if (input.brand === "TARAVILLE" && row.label.startsWith("เงินดาวน์")) return step("รับเงินดาวน์", "down", can["financial.prepare"], { task: "receive-down-payment" });
    // ADR 0091: the balance and the transfer charges are received as one amount.
    if (input.brand === "TARAVILLE" && input.hasSettlement && row.label !== "วันทำสัญญา") return step("รับเงินวันโอน", "transfer", can["financial.prepare"], { task: "receive-transfer-day" });
    if (row.needsAcceptance && !row.accepted) return step(`ตรวจรับงาน ${row.label}`, "money", can["acceptance.record"], { anchor: "schedule", task: "acceptance", row: row.id });
    // ADR 0091: a Taraville invoice is optional, so the step is receiving the money.
    if (!row.hasInvoice && (input.brand !== "TARAVILLE" || row.isCreditCovered)) return step(`${row.isCreditCovered ? "บันทึกงวดที่ชำระครบด้วยเครดิตเดิม" : "ออกใบแจ้งชำระ"} ${row.label}`, "money", can["billing.issue"], { anchor: "schedule", task: "issue-invoice", row: row.id });
    const isContractDay = input.brand === "TARAVILLE" && row.label === "วันทำสัญญา";
    return row.outstanding ? step(`รับชำระ ${row.label}`, isContractDay ? "sale-contract" : "money", can["financial.prepare"], { anchor: isContractDay ? undefined : "schedule", task: "prepare-instalment", row: row.id }) : null;
  }
  const prepare = can["financial.prepare"];
  if (input.brand === "TARAVILLE") {
    // A draft cannot change its plot, so one that lost it to another project has to start over.
    if (input.status === "draft" && input.isPlotTaken) return step("แปลงนี้ถูกโครงการอื่นจองแล้ว", "overview", can["contract.cancel"], { task: "close", hint: "ปิดงานนี้แล้วเปิดโครงการใหม่ด้วยแปลงอื่น หรือรอให้แปลงนี้ว่าง" });
    if (!input.hasNetPrice) return step("กรอกข้อมูลการขายและราคา", "overview", prepare, { anchor: "edit", task: "edit-case" });
    if (!input.hasSummary || !input.isBookingDue) return step("บันทึกสรุปการจอง", "summary", prepare, { task: "booking-summary", hint: "สรุปราคา ของแถม และยอดจองให้ลูกค้าก่อนทำสัญญาจอง" });
    if (input.status === "draft") return step("ทำสัญญาจอง", "booking", prepare, { kind: "reserve", task: "reserve", hint: "ร่างยังไม่กันแปลง ทำสัญญาจองแล้วแปลงจะไม่ถูกขายซ้ำ" });
    if (!input.hasBookingContract) return step("ทำสัญญาจองฉบับใหม่", "booking", prepare, { kind: "reserve", task: "reserve", hint: "แปลง ราคา หรือสรุปการจองเปลี่ยนไปจากสัญญาจองฉบับเดิม" });
    if (!input.isBookingPaid) return step("รับเงินจอง", "booking", prepare, { task: "prepare-payment", hint: "ต้องรับเงินจองครบก่อน จึงทำสัญญาจะซื้อจะขายได้" });
    return step("ให้ลูกค้าเซ็นสัญญาจะซื้อจะขาย", "sale-contract", can["contract.sign"], { task: "sign-property-contract",
      hint: "พิมพ์สัญญาให้ลูกค้าเซ็น แล้วบันทึกพร้อมรูปสัญญาที่ลงนาม" });
  }
  if (input.contract === "draft") return step("ตรวจร่างและล็อกสัญญาเพื่อเซ็น", "documents", prepare, { anchor: "contract", task: "lock-contract", row: input.contractId });
  if (input.contract === "awaiting") return step("บันทึกลงนามสัญญา", "documents", can["contract.sign"], { anchor: "contract", task: "sign-contract", row: input.contractId });
  if (input.quotations.accepted > 0) return step("เตรียมสัญญาจากใบเสนอราคาที่ลูกค้ายอมรับ", "documents", prepare, { anchor: "contract", task: "prepare-contract" });
  if (input.quotations.offered > 0) return step("บันทึกลูกค้ายอมรับใบเสนอราคา", "documents", prepare, { anchor: "contract", task: "accept-quotation", row: input.quotations.offeredId });
  if (!input.hasDesignPlan) return step("กำหนดค่าออกแบบ", "documents", prepare, { anchor: "design", task: "design" });
  const fee = input.design?.canCollect ? designFeeStep(input.design, can) : null;
  if (fee) return fee;
  return step("จัดทำใบเสนอราคา", "documents", prepare, { anchor: "contract", task: "issue-quotation" });
}

export type MoneySummaryInput = {
  net: string | null;
  payments: { amount_cents: string; totals: Record<string, string> }[];
  instalments: { is_active: boolean; net_cents: string; charge_kind?: "house" | "transfer";
    balance: { outstanding_cents: string; allocated_cents?: string } | null }[];
  closeout?: { remaining_cents: string } | null;
};

export function moneySummary({ net, payments, instalments, closeout }: MoneySummaryInput) {
  const zero = BigInt(0);
  const gross = payments.reduce((sum, payment) => sum + BigInt(payment.amount_cents), zero);
  const refunded = payments.reduce((sum, payment) => sum + BigInt(payment.totals.refunded_cents ?? "0"), zero);
  // ADR 0087: transfer fee and meter rows are reported apart from the house price.
  const transferRows = instalments.filter(row => row.is_active && row.charge_kind === "transfer");
  const transferPaid = transferRows.reduce((sum, row) => sum + BigInt(row.balance?.allocated_cents ?? "0"), zero);
  const netReceived = gross > refunded ? gross - refunded : zero;
  const received = netReceived > transferPaid ? netReceived - transferPaid : zero;
  const active = instalments.filter(row => row.is_active && row.charge_kind !== "transfer");
  let outstanding: bigint | null = null;
  if (closeout) outstanding = BigInt(closeout.remaining_cents);
  else if (active.length) outstanding = active.reduce((sum, row) => sum + BigInt(row.balance?.outstanding_cents ?? row.net_cents), zero);
  else if (net !== null) outstanding = BigInt(net) > received ? BigInt(net) - received : zero;
  const transfer = transferRows.length ? {
    total: transferRows.reduce((sum, row) => sum + BigInt(row.net_cents), zero).toString(),
    outstanding: transferRows.reduce((sum, row) => sum + BigInt(row.balance?.outstanding_cents ?? row.net_cents), zero).toString(),
  } : null;
  return { net, received: received.toString(), outstanding: outstanding?.toString() ?? null, ...(transfer && { transfer }) };
}

// Instalments 1 and 2: bill on delivery, then record the payment. Once instalment 3 is billed the quotation leads (ADR 0058).
function designFeeStep(design: DesignFacts, can: Record<string, boolean>): NextStep | null {
  for (const [index, row] of design.instalments.entries()) {
    if (BigInt(row.amount) <= BigInt(0) || row.bill === "settled") continue;
    const n = index + 1;
    // Not formatMoney: a runtime import would stop node running case-progress.check.mts; design fees stay far below 2^53 cents.
    const money = `${new Intl.NumberFormat("th-TH", { minimumFractionDigits: 2 }).format(Number(row.amount) / 100)} บาท`;
    if (row.bill === "none") return { title: `ส่งมอบ${designDeliveries[index]}ให้ลูกค้า แล้วออกใบแจ้งชำระค่าออกแบบงวดที่ ${n} · ${money}`,
      hint: "ออกใบแจ้งชำระเมื่อส่งมอบงานแต่ละชิ้นแล้ว", tab: "design", anchor: "design-fees", allowed: can["billing.issue"],
      task: "issue-design-invoice", row: String(n) };
    if (n === design.instalments.length) return null;
    return { title: `รอลูกค้าชำระค่าออกแบบงวดที่ ${n} · ${money}`, hint: "ลูกค้าโอนแล้วให้บันทึกเงินเข้า", tab: "design", anchor: "design-fees",
      allowed: can["financial.prepare"], task: "prepare-design-payment", row: row.billId };
  }
  return null;
}
