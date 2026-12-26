import { bkpWorkflow } from "./bkp-workflow";
import type { AgreementDetail } from "./agreement-models";
import type { CollectionPoint } from "./collection-points";
import { isFreeDesign } from "./design-fees";
import type { FinancialDetail } from "./financial-models";
import { formatMoney } from "./money";
import type { SalesCase } from "./models";
import { isBookingPaid, type Reservation } from "./reservation-models";
import type { Task, TaskName } from "./tasks";

type Input = {
  sale: Pick<SalesCase, "brand" | "status">; finance: FinancialDetail; agreement: AgreementDetail; reservation?: Reservation | null; tasks: Task[]; points: CollectionPoint[];
};
/** One paper of a project in the order it is made. `action` is the task this person can do for it now. */
export type DocumentStep = { title: string; note: string; isDone: boolean; action?: Task };
type Doc = FinancialDetail["documents"][number];

const newest = (docs: Doc[], kind: string) => docs.filter(doc => doc.kind === kind && doc.state !== "cancelled")
  .sort((a, b) => b.document_date.localeCompare(a.document_date) || (b.number ?? "").localeCompare(a.number ?? "")).at(0);
const isPaid = (row: { balance?: { outstanding_cents: string } | null }) => row.balance?.outstanding_cents === "0";

/** Why a reserved Taraville sale cannot have its sale contract yet; null when nothing holds it back. */
export function saleContractWait(status: string, reservation: Reservation | null | undefined) {
  if (status !== "reserved" || !reservation) return null;
  if (!reservation.booking_contract_id) return "ต้องมีสัญญาจองที่ตรงกับแปลงและราคาปัจจุบันก่อน";
  if (isBookingPaid(reservation)) return null;
  return `ต้องรับเงินจองให้ครบก่อน รับแล้ว ${formatMoney(reservation.booking_received_cents)} จาก ${formatMoney(reservation.summary?.booking_cents ?? "0")} บาท`;
}

function bkpSteps({ finance, agreement, tasks }: Input): DocumentStep[] {
  const first = (...names: TaskName[]) => names.flatMap(name => tasks.find(task => task.name === name) ?? [])[0];
  const flow = bkpWorkflow(finance, agreement);
  const plan = finance.design_plan, isFree = !!plan && isFreeDesign(plan.instalments);
  const fees = plan?.instalments.flatMap((amount, index) => amount === "0" ? [] : [index + 1]) ?? [];
  const billed = fees.filter(position => finance.design_bills.some(bill => bill.position === position && bill.state === "issued")).length;
  const quote = agreement.documents.filter(doc => doc.kind === "quotation" && doc.state !== "cancelled").sort((a, b) => b.revision - a.revision);
  const accepted = quote.find(doc => doc.state === "accepted"), latest = accepted ?? quote[0];
  const contract = flow.contract, isSigned = contract?.state === "signed";
  const rows = agreement.instalments.filter(row => row.is_active), withBill = rows.filter(row => row.invoice_document_id).length;
  const receipts = finance.documents.filter(doc => doc.kind === "receipt" && doc.state !== "cancelled").length;
  return [
    isFree ? { title: "ค่าออกแบบ", note: "ออกแบบฟรี ไม่มีใบแจ้งชำระ", isDone: true }
      : { title: "ใบแจ้งชำระค่าออกแบบ", note: plan ? `ออกแล้ว ${billed} จาก ${fees.length} งวด` : "ยังไม่ได้กำหนดค่าออกแบบ", isDone: !!plan && billed === fees.length, action: first(plan ? "issue-design-invoice" : "design") },
    { title: "ใบเสนอราคา", note: accepted ? `ฉบับที่ ${accepted.revision} ลูกค้ายอมรับแล้ว` : latest ? `ฉบับที่ ${latest.revision} รอลูกค้ายอมรับ` : "ยังไม่ได้ทำ", isDone: !!accepted,
      action: first("accept-quotation", "issue-quotation") },
    { title: "สัญญาก่อสร้าง", note: isSigned ? `${contract?.number ?? ""} ลงนามแล้ว`.trim() : contract?.state === "awaiting_signature" ? `${contract.number ?? ""} รอลงนาม`.trim() : contract ? "ร่างยังไม่ล็อก" : "ทำได้หลังลูกค้ายอมรับใบเสนอราคา",
      isDone: isSigned, action: first("sign-contract", "lock-contract", "prepare-contract") },
    { title: "ใบแจ้งชำระงวดงาน", note: rows.length ? `ออกแล้ว ${withBill} จาก ${rows.length} งวด` : "ทำได้หลังลงนามสัญญา", isDone: rows.length > 0 && withBill === rows.length, action: first("issue-invoice", "acceptance") },
    { title: "ใบเสร็จรับเงิน", note: finance.pending.length ? `มีเงินเข้ารอยืนยัน ${finance.pending.length} รายการ` : receipts ? `ออกแล้ว ${receipts} ฉบับ ออกให้เองเมื่อยืนยันรับเงิน` : "ออกให้เองเมื่อยืนยันรับเงิน",
      isDone: agreement.is_settled && !finance.pending.length, action: first("confirm-payment", "prepare-instalment", "prepare-design-payment") },
  ];
}

function taravilleSteps({ sale, finance, agreement, reservation, tasks, points }: Input): DocumentStep[] {
  const task = (name: TaskName) => tasks.find(item => item.name === name);
  const point = (key: CollectionPoint["key"]) => points.find(item => item.key === key);
  // While the sale is open only the papers that match its plot and price count (ADR 0087).
  const isOpen = sale.status === "draft" || sale.status === "reserved";
  const summary = isOpen ? reservation?.summary ?? undefined : newest(finance.documents, "summary");
  const booking = isOpen ? finance.documents.find(doc => doc.id === reservation?.booking_contract_id) : newest(finance.documents, "booking");
  const contract = newest(finance.documents, "contract"), settlement = newest(finance.documents, "settlement");
  const bookingMoney = point("booking"), down = point("down"), transfer = point("transfer");
  const downs = agreement.instalments.filter(row => row.is_active && row.label.startsWith("เงินดาวน์"));
  const isDownDone = !!contract && (!down || down.outstanding === "0");
  const afterContract = "ทำได้หลังเซ็นสัญญาจะซื้อจะขาย";
  const step = (title: string, isDone: boolean, note: string, action?: Task): DocumentStep => ({ title, note, isDone, action: isDone ? undefined : action });
  return [
    step("สรุปการจอง", !!summary, summary?.number ?? "ยังไม่ได้ทำ", task("booking-summary")),
    step("สัญญาจอง", !!booking, booking ? `${booking.number ?? ""}${sale.status === "reserved" ? " กันแปลงแล้ว" : ""}`.trim() : "ทำได้หลังทำสรุปการจอง", task("reserve")),
    step("รับเงินจอง", bookingMoney?.outstanding === "0", !bookingMoney ? "สรุปการจองยังไม่มียอดเงินจอง" : bookingMoney.outstanding === "0" ? `รับครบ ${formatMoney(bookingMoney.total)} บาท`
      : bookingMoney.note ?? `ค้าง ${formatMoney(bookingMoney.outstanding)} จาก ${formatMoney(bookingMoney.total)} บาท`, bookingMoney?.receive),
    step("สัญญาจะซื้อจะขาย", !!contract, contract ? `${contract.number ?? ""} ลงนามแล้ว`.trim() : saleContractWait(sale.status, reservation) ?? (sale.status === "reserved" ? "ถึงขั้นนี้แล้ว" : "ทำได้หลังทำสัญญาจอง"), task("sign-property-contract")),
    step("ใบแจ้งชำระและใบเสร็จงวดดาวน์", isDownDone, !contract ? afterContract : downs.length ? `รับแล้ว ${downs.filter(isPaid).length} จาก ${downs.length} งวด` : "รายการนี้ไม่มีงวดดาวน์", down?.receive),
    step("สรุปยอดวันโอนและใบแจ้งชำระวันโอน", !!settlement && (!transfer || transfer.outstanding === "0"), !contract ? afterContract : !isDownDone ? "ทำได้หลังรับดาวน์ครบ" : settlement ? `${settlement.number ?? ""} รอรับเงินวันโอน`.trim() : "ถึงขั้นนี้แล้ว",
      isDownDone ? settlement ? transfer?.receive ?? transfer?.issue : task("transfer-amount") : undefined),
  ];
}

/** The papers of a project in the order they are made, for the เอกสาร tab. */
export const documentSteps = (input: Input): DocumentStep[] => input.sale.brand === "BAAN_KUNAPAP" ? bkpSteps(input) : taravilleSteps(input);
