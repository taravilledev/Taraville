import type { SalesCase } from "./models";
import type { FinancialDetail } from "./financial-models";
import type { AgreementDetail } from "./agreement-models";
import type { Refund } from "./refund-models";
import { isBookingDue, isBookingPaid, type Reservation } from "./reservation-models";
import type { TaskContext } from "./tasks";
import { billingNoteReadiness } from "./billing-note";
import { downPlan } from "./down-plan";
import { isTransferRow, transferDay } from "./transfer-day";

type Source = {
  sale: SalesCase; finance: FinancialDetail | null; agreement: AgreementDetail | null; refunds: Refund[]; staffId: string;
  closeout: { refund_due_cents: string } | null; reservation: Reservation | null; work: { id: string; accepted: boolean }[];
};

/** Reduces what the case page loaded to the plain facts the task registry decides on. */
export function taskContext({ sale, finance, agreement, refunds, staffId, closeout, reservation, work }: Source): TaskContext {
  const rows = (agreement?.instalments ?? []).filter(row => row.is_active);
  const down = sale.brand === "TARAVILLE" ? downPlan(agreement?.instalments ?? [], "") : null;
  const hasSettlement = finance?.documents.some(doc => doc.kind === "settlement" && doc.state === "issued") ?? false;
  const isTransferDay = (row: (typeof rows)[number]) => sale.brand === "TARAVILLE" && isTransferRow(row);
  const transfer = sale.brand === "TARAVILLE" && (sale.status === "contracted" || sale.status === "completed") && hasSettlement ? transferDay(rows) : null;
  // ADR 0091: Taraville money needs no invoice first. The transfer day is received as one amount, and down payments have their plan.
  const isOpenWithoutInvoice = (row: (typeof rows)[number]) => sale.brand === "TARAVILLE" && !isTransferDay(row) && !row.label.startsWith("เงินดาวน์")
    && (!row.needs_acceptance || row.accepted_at != null)
    && (row.balance?.is_active ?? sale.status === "contracted");
  // Once a closing agreement is signed, only what it leaves due back and nobody has asked for yet can be requested.
  const requested = refunds.filter(refund => refund.state === "pending" || refund.state === "approved")
    .reduce((sum, refund) => sum + BigInt(refund.amount_cents), BigInt(0));
  const isDueBack = !closeout || BigInt(closeout.refund_due_cents) > requested;
  return {
    brand: sale.brand, status: sale.status, can: { ...sale.permissions, "financial.view": sale.can_finance },
    canAssign: sale.can_assign, hasNetPrice: sale.net_price_cents != null,
    isSettled: agreement?.is_settled ?? false, hasHandover: sale.handover_date != null, canComplete: sale.can_complete,
    isWorkAccepted: rows.every(row => !row.needs_acceptance || row.accepted_at != null),
    design: { canChange: finance?.can_change_design ?? false, amounts: finance?.design_plan?.instalments,
      legacyReceived: finance?.design_legacy_received_cents,
      legacyLocked: finance?.design_legacy_has_payments || finance?.pending.some(payment => payment.kind === "design_fee" && !finance.design_bills.some(bill => bill.pending_id === payment.id)),
      bills: finance?.design_bills.map(bill => ({ id: bill.id, position: bill.position, state: bill.state, pendingId: bill.pending_id, received: bill.received_cents, hasConfirmed: bill.has_confirmed_payment })) },
    hasTransferDate: sale.transfer_date != null,
    isBalanceOpen: sale.transfer_date == null && !finance?.pending.some(payment => payment.is_transfer) && (() => {
      const balance = rows.filter(row => row.charge_kind === "house").sort((a, b) => b.position - a.position)[0];
      // Money received or waiting without an invoice closes the balance as an invoice does.
      const isOpen = (row: (typeof rows)[number]) => !row.invoice_id && (!row.balance || row.net_cents === "0");
      return !!balance && isOpen(balance) && rows.every(row => row.charge_kind !== "transfer" || isOpen(row));
    })(),
    hasUnpaidDown: down != null && down.outstanding > BigInt(0), isDownPlanClosed: down?.isClosed ?? false,
    hasSettlement,
    canReserve: isBookingDue(reservation) && !reservation?.is_taken, hasBookingContract: reservation?.booking_contract_id != null, isBookingPaid: isBookingPaid(reservation),
    hasRefundable: (finance?.payments.length ?? 0) > 0 && isDueBack, plotHeld: reservation?.active ?? false, unitOptions: reservation?.options.length ?? 0,
    pendingPaymentIds: finance?.pending.map(payment => payment.id) ?? [],
    receipts: finance?.documents.filter(doc => doc.kind === "receipt").map(doc => ({ id: doc.id, state: doc.state })) ?? [],
    quotations: agreement?.documents.filter(doc => doc.kind === "quotation").map(doc => ({
      id: doc.id, state: doc.state, hasPrice: BigInt(doc.payload.total_cents ?? "0") > BigInt(0) && doc.payload.price_set !== false,
    })) ?? [],
    contracts: agreement?.documents.filter(doc => doc.kind === "contract").map(doc => ({
      id: doc.id, state: doc.state, hasSeparateDesignFee: doc.payload.design_fee_separate === true,
    })) ?? [],
    // A row can hold money without an invoice (ADR 0091); with nothing left to pay it needs none.
    instalments: rows.map(row => ({ id: row.id, needsAcceptance: row.needs_acceptance, accepted: row.accepted_at != null, hasInvoice: row.invoice_id != null || row.balance?.outstanding_cents === "0",
      canReceive: !(transfer && isTransferDay(row)) && (row.invoice_id != null ? row.balance?.is_active === true : isOpenWithoutInvoice(row)) && (row.balance?.outstanding_cents ?? row.net_cents) !== "0", isTransferDay: isTransferDay(row) })),
    owesTransferDay: transfer != null && transfer.outstanding !== "0", hasOpenTransferInvoice: transfer?.documentId != null, hasOpenBookingInvoice: reservation?.booking_invoice != null,
    cancellableInvoiceIds: [...new Set([...rows.flatMap(row => row.can_cancel_invoice && row.invoice_document_id ? [row.invoice_document_id] : []),
      ...(reservation?.booking_invoice?.can_cancel ? [reservation.booking_invoice.document_id] : [])])],
    isBillingNoteReady: billingNoteReadiness({ status: sale.status, isIssuerReady: finance?.issuer_ready ?? false, accountCount: finance?.issuer?.payment_accounts.length ?? 0 }).every(need => need.isDone),
    billingNoteIds: finance?.documents.filter(doc => doc.kind === "billing_note" && doc.state === "issued").map(doc => doc.id) ?? [],
    workAcceptance: work, refunds: refunds.map(refund => ({ id: refund.id, state: refund.state, isMine: refund.requested_by === staffId })),
  };
}
