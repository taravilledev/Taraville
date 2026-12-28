import { isBookingDue, isBookingPaid, reservationSchema } from "./reservation-models";
import { dueNote } from "./due-note";
import "server-only";
import { z } from "zod";
import type { requireStaff } from "@/lib/supabase/staff";
import { financialSchema } from "./financial-models";
import { agreementSchema } from "./agreement-models";
import { refundSchema } from "./refund-models";
import { closedStage, moneySummary, nextStep, projectProgress, type NextStepInput } from "./case-progress";
import { caseMoney } from "./case-money";
import { todayInBangkok } from "./date";
import { houseLabel } from "./house-label";
import { caseListRowSchema, type SalesCase } from "./models";
import { bkpWorkflow } from "./bkp-workflow";
import { taskContext } from "./task-context";
import { designFacts } from "./tasks";

type Supabase = Awaited<ReturnType<typeof requireStaff>>["supabase"];

const workSchema = z.object({ id: z.uuid(), position: z.number().int(), progress_percent: z.number().nullable(), accepted: z.boolean(),
  requires_acceptance_date: z.boolean().nullish().transform(value => value ?? false),
  acceptance_date: z.iso.date().nullable().optional(), due_date: z.iso.date().nullable().optional() }).array();
const closeoutSchema = z.object({ document_id: z.uuid(), retained_cents: z.string(), received_cents: z.string(),
  remaining_cents: z.string(), refund_due_cents: z.string() }).nullable();

/** Runs one case-scoped read only when `when` holds, and fails with a message the page can show. */
async function read<T>(supabase: Supabase, when: boolean, name: string, caseId: string, failure: string, parse: (data: unknown) => T) {
  if (!when) return null;
  const { data, error } = await supabase.rpc(name, { p_case_id: caseId });
  if (error) throw new Error(failure);
  return parse(data);
}

/** Since when the next task has waited. Only the list read stores it, so this asks the list for one code; without it no age is shown. */
async function waitingSince(supabase: Supabase, { id, code, can_finance }: SalesCase) {
  if (!can_finance) return null;
  const { data, error } = await supabase.rpc("sales_case_list", { p_status: "all", p_brand: null, p_query: code });
  const rows = error ? null : caseListRowSchema.array().safeParse(data);
  return rows?.success ? rows.data.find(row => row.id === id)?.facts?.waiting_since ?? null : null;
}

/** Everything the case summary and the Lead card derive from one case. Finance reads run only for `can_finance`. */
export async function loadCaseData(supabase: Supabase, sale: SalesCase) {
  const id = sale.id; const canFinance = sale.can_finance;
  const [workRead, financeRead, agreementRead, closeoutRead, reservationRead, refundRead, waiting] = await Promise.all([
    read(supabase, !canFinance && sale.brand === "BAAN_KUNAPAP" && sale.status === "contracted" && sale.permissions["acceptance.record"],
      "sales_acceptance_detail", id, "โหลดรายการตรวจรับไม่ได้ กรุณาลองใหม่", data => workSchema.parse(data)),
    read(supabase, canFinance, "sales_financial_detail", id, "โหลดข้อมูลรับเงินไม่ได้ กรุณาลองใหม่", data => financialSchema.parse(data)),
    read(supabase, canFinance, "sales_agreement_detail", id, "โหลดข้อมูลสัญญาไม่ได้ กรุณาลองใหม่", data => agreementSchema.parse(data)),
    read(supabase, canFinance && sale.status === "cancelled", "sales_closeout_detail", id, "โหลดยอดปิดงานไม่ได้ กรุณาลองใหม่", data => closeoutSchema.parse(data ?? null)),
    read(supabase, canFinance && sale.brand === "TARAVILLE", "sales_reservation_detail", id, "โหลดสถานะจองไม่ได้ กรุณาลองใหม่", data => reservationSchema.parse(data)),
    read(supabase, canFinance, "sales_refund_detail", id, "โหลดข้อมูลคืนเงินไม่ได้ กรุณาลองใหม่", data => refundSchema.array().parse(data)),
    waitingSince(supabase, sale),
  ]);
  const work = workRead ?? []; const finance = financeRead; const agreement = agreementRead;
  const closeout = closeoutRead; const reservation = reservationRead; const refunds = refundRead ?? [];

  const pending = finance?.pending.length ?? 0;
  const rows = (agreement?.instalments ?? []).filter(row => row.is_active).sort((a, b) => a.position - b.position);
  const row = rows.find(item => item.balance?.outstanding_cents !== "0");
  const contract = agreement?.documents.find(doc => doc.kind === "contract" && ["draft", "awaiting_signature", "signed"].includes(doc.state));
  const quotations = agreement?.documents.filter(doc => doc.kind === "quotation" && doc.payload.price_set !== false && BigInt(doc.payload.total_cents ?? "0") > BigInt(0)) ?? [];
  const net = sale.brand === "BAAN_KUNAPAP" && !contract ? null : sale.net_price_cents ?? null;
  const due = sale.brand === "TARAVILLE" ? dueNote({ status: sale.status, summary: reservation?.summary ?? null, bookingReceived: reservation?.booking_received_cents ?? "0",
    instalment: row ? { label: row.label, outstanding_cents: row.balance?.outstanding_cents ?? row.net_cents, due_date: row.due_date } : null }) : null;
  const summary = finance && agreement ? { ...moneySummary({ net, payments: finance.payments, instalments: agreement.instalments, closeout }), due } : null;
  const flow = finance && agreement && sale.brand === "BAAN_KUNAPAP" ? bkpWorkflow(finance, agreement) : null;
  // staffId only marks the viewer's own refunds, which the design facts do not read.
  const design = flow && finance && agreement ? designFacts(taskContext({ sale, finance, agreement, refunds, staffId: "", closeout, reservation, work }),
    { feesPaid: flow.done.fees, hasQuotation: flow.quotations.length > 0 }) : undefined;
  const input: NextStepInput | null = finance && agreement ? {
    brand: sale.brand, status: sale.status, can: sale.permissions, hasNetPrice: sale.net_price_cents != null,
    hasSummary: reservation?.summary != null, hasBookingContract: reservation?.booking_contract_id != null, isPlotTaken: reservation?.is_taken ?? false, isHouseFinished: reservation?.is_finished ?? false,
    hasSettlement: finance.documents.some(doc => doc.kind === "settlement" && doc.state === "issued"), isBookingPaid: isBookingPaid(reservation),
    isBookingDue: isBookingDue(reservation),
    hasDesignPlan: finance.design_plan != null, pendingPayments: pending,
    refundsToAct: refunds.filter(refund => refund.state === "pending" || refund.state === "approved").length,
    plotHeld: reservation?.active ?? false, isSettled: agreement.is_settled,
    hasHandover: sale.handover_date != null, canComplete: sale.can_complete,
    quotations: { offered: quotations.filter(doc => doc.state === "offered").length, accepted: quotations.filter(doc => doc.state === "accepted").length,
      // Latest offered revision, the same pick as sales_case_facts (revision desc, then id desc).
      offeredId: quotations.filter(doc => doc.state === "offered").sort((a, b) => b.revision - a.revision || b.id.localeCompare(a.id))[0]?.id },
    contract: contract ? contract.state === "signed" ? "signed" : contract.state === "draft" ? "draft" : "awaiting" : "none", contractId: contract?.id,
    instalment: row ? { id: row.id, label: row.label, needsAcceptance: row.needs_acceptance, accepted: row.accepted_at != null,
      hasInvoice: row.invoice_id != null, outstanding: row.balance?.outstanding_cents !== "0", isCreditCovered: row.net_cents === "0" } : null,
    design,
  } : null;
  const step = input ? nextStep(input) : null;
  const progress = input ? projectProgress(input) : null;
  // The booking money of a closed project may have been paid back since; receiving it is what passed the stage.
  const stoppedAt = input ? closedStage({ ...input, isBookingPaid: input.isBookingPaid || !!finance?.payments.some(payment => payment.kind === "booking") }) : null;
  const money = finance && agreement && summary ? caseMoney({ sale, finance, agreement, reservation, summary, closeout, today: todayInBangkok() }) : null;
  return { work, finance, agreement, closeout, reservation, refunds, summary, step, progress, stoppedAt, money, house: houseLabel(sale, reservation), waitingSince: waiting };
}
