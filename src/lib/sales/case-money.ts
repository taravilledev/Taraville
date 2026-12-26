import type { AgreementDetail } from "./agreement-models";
import { collectionTotals } from "./collection-totals";
import { reportRows } from "./finance-collection";
import type { FinancialDetail } from "./financial-models";
import type { SalesCase } from "./models";
import type { Reservation } from "./reservation-models";

type Input = {
  sale: Pick<SalesCase, "id" | "brand" | "status" | "net_price_cents">; finance: FinancialDetail; agreement: AgreementDetail; reservation: Reservation | null;
  summary: { net: string | null; received: string }; closeout: { remaining_cents: string } | null; today: string;
};
/** What the customer pays now, what of it is late, and what comes later. Satang strings; a null `value` or `rest` is not known yet. */
export type CaseMoney = {
  label: string; value: string | null; parts?: { construction: string; design: string };
  received: string; due: string; overdue: string; rest: string | null; restLabel: string; pending: string;
};
const ZERO = BigInt(0);
const atLeastZero = (amount: bigint) => amount > ZERO ? amount : ZERO;

// A quality-house project without a price yet is worth its design fee; a separate fee adds to the price (ADR 0058).
function bkpValue({ finance, agreement, summary }: Input): Pick<CaseMoney, "label" | "value" | "parts"> {
  const fee = finance.design_plan?.total_cents ?? null;
  if (summary.net === null) return fee && fee !== "0" ? { label: "ค่าออกแบบ (ยังไม่มีมูลค่าสัญญา)", value: fee } : { label: "มูลค่าโครงการ", value: null };
  const isSeparate = agreement.documents.some(doc => doc.kind === "contract" && ["draft", "awaiting_signature", "signed"].includes(doc.state) && doc.payload.design_fee_separate === true);
  return isSeparate && fee ? { label: "มูลค่าโครงการ", value: (BigInt(summary.net) + BigInt(fee)).toString(), parts: { construction: summary.net, design: fee } }
    : { label: "มูลค่าโครงการ", value: summary.net };
}

// Invoices are optional for Taraville (ADR 0091): money is due once its step has come, and late once its planned or invoiced day has passed.
function taravilleSplit({ sale, finance, agreement, reservation, today }: Input) {
  if (sale.status !== "contracted" && sale.status !== "completed") {
    const invoice = reservation?.booking_invoice;
    const due = reservation?.booking_contract_id ? atLeastZero(BigInt(reservation.summary?.booking_cents ?? "0") - BigInt(reservation.booking_received_cents)) : ZERO;
    return { due, overdue: invoice && invoice.due_date < today ? BigInt(invoice.outstanding_cents) : ZERO };
  }
  const hasSettlement = finance.documents.some(doc => doc.kind === "settlement" && doc.state === "issued");
  return agreement.instalments.filter(row => row.is_active && row.charge_kind !== "transfer").reduce((sum, row) => {
    const owed = BigInt(row.balance?.outstanding_cents ?? row.net_cents);
    const day = row.invoice_due_date ?? row.plan_date ?? null;
    const isDue = row.invoice_id !== null || row.label === "เงินจอง" || row.label === "วันทำสัญญา" || (row.label === "ยอดคงเหลือ" ? hasSettlement : day !== null && day <= today);
    return isDue ? { due: sum.due + owed, overdue: day !== null && day < today ? sum.overdue + owed : sum.overdue } : sum;
  }, { due: ZERO, overdue: ZERO });
}

export function caseMoney(input: Input): CaseMoney {
  const { sale, finance, agreement, summary, closeout, today } = input;
  const isBkp = sale.brand === "BAAN_KUNAPAP";
  // The finance report counts instalments only, so before a contract has any this figure must not carry the report's name.
  const isSigned = agreement.instalments.some(row => row.is_active);
  const { label, value, parts } = isBkp ? bkpValue(input) : { label: "ราคาสุทธิ", value: sale.net_price_cents ?? null, parts: undefined };
  const base = { label, value, ...(parts && { parts }), received: summary.received, restLabel: !isBkp ? "เก็บขั้นถัดไป" : isSigned ? "ยังไม่ออกบิล" : "ยังไม่ทำสัญญา",
    pending: finance.pending.reduce((sum, item) => sum + BigInt(item.amount_cents), ZERO).toString() };
  // A cancelled project collects only what its closing agreement says.
  if (sale.status === "cancelled") return { ...base, due: closeout?.remaining_cents ?? "0", overdue: "0", rest: null };
  const totals = isBkp ? collectionTotals(reportRows(sale.id, finance, agreement, false), today) : null;
  const { due, overdue } = totals ? { due: totals.billed, overdue: totals.overdue } : taravilleSplit(input);
  // The signed instalments say what is left; before them it is the price less what is paid and due.
  const rest = totals && isSigned ? totals.unbilled : value === null ? null : atLeastZero(BigInt(value) - BigInt(summary.received) - due);
  return { ...base, due: due.toString(), overdue: overdue.toString(), rest: rest?.toString() ?? null };
}
