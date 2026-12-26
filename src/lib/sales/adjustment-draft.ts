import { z } from "zod";
import { parseMoney } from "./money";

/** What an amendment or a closing agreement prints. The page that makes one draws the same paper before it is saved. */
export const adjustmentSchema = z.object({
  reason: z.string(), agreement_text: z.string(), total_cents: z.string().optional(),
  contract_number: z.string().optional(), development: z.string().optional(), plot: z.string().optional(),
  retained_cents: z.string().optional(), received_cents: z.string().optional(),
  remaining_cents: z.string().optional(), refund_due_cents: z.string().optional(),
  // Amendments kept both schedules from the start; only those made since ADR 0096 print them.
  prints_schedule: z.boolean().optional(),
  previous_schedule: z.object({ id: z.string(), label: z.string(), gross_cents: z.string(), credit_cents: z.string() }).array().optional(),
  revised_amounts: z.object({ id: z.string(), gross_cents: z.string(), credit_cents: z.string() }).array().optional(),
});
export type Adjustment = z.infer<typeof adjustmentSchema>;

export const refundChoices = { none: "ไม่คืนเงิน", all: "คืนเงินทั้งหมด", amount: "คืนเงินบางส่วน" } as const;
export type RefundChoice = keyof typeof refundChoices;
/** ADR 0087: the Taraville cancel form has no agreement text; the refund choice and reason make it. */
export const cancelText = (choice: RefundChoice, reason: string) => `ยกเลิกการจอง/สัญญา · ${refundChoices[choice]} · เหตุผล: ${reason.trim()}`;

/** A typed amount in cents, or null while it is not one. Commas come along when an amount is pasted. */
export function typedCents(value: string): string | null {
  try { return parseMoney(value.replaceAll(",", "")); } catch { return null; }
}

const ZERO = BigInt(0);
const sum = (values: string[]) => values.reduce((total, value) => total + BigInt(value), ZERO);

/** Money in hand: received less paid back, as the database counts it when a project closes. */
export function moneyInHand(payments: { amount_cents: string; totals: Record<string, string> }[]): string {
  return (sum(payments.map(row => row.amount_cents)) - sum(payments.map(row => row.totals.refunded_cents ?? "0"))).toString();
}

/** The four amounts of a closing agreement (`sales_close_case`). `retained` is null while its amount is not typed yet. */
export function closingAmounts(received: string, retained: string | null): Pick<Adjustment, "retained_cents" | "received_cents" | "remaining_cents" | "refund_due_cents"> {
  if (retained === null) return { received_cents: received };
  const difference = BigInt(retained) - BigInt(received);
  return { retained_cents: retained, received_cents: received, remaining_cents: (difference > ZERO ? difference : ZERO).toString(), refund_due_cents: (difference < ZERO ? -difference : ZERO).toString() };
}
/** What the company keeps when a Taraville sale is cancelled. */
export const retainedFor = (choice: RefundChoice, received: string, typed: string) => choice === "none" ? received : choice === "all" ? "0" : typedCents(typed);

/** The rows of the old and new instalment table. A row without a new amount is still being typed. */
export function scheduleChange({ previous_schedule: before = [], revised_amounts: after = [] }: Pick<Adjustment, "previous_schedule" | "revised_amounts">) {
  const rows = before.map(old => {
    const next = after.find(row => row.id === old.id);
    return { ...old, next, change: next && (BigInt(next.gross_cents) - BigInt(old.gross_cents)).toString() };
  });
  return { rows, before: sum(before.map(row => row.gross_cents)).toString(), after: rows.every(row => row.next) ? sum(rows.map(row => row.next!.gross_cents)).toString() : undefined };
}

export type AmendRow = { id: string; label: string; oldGross: string; gross: string; credit: string };
/** The first row that cannot be saved and its field, and the new total once every row can. */
export function amendProblem(rows: AmendRow[]): { why: string; field: string } | null {
  for (const row of rows) {
    const gross = typedCents(row.gross), credit = typedCents(row.credit);
    if (gross === null) return { why: `ใส่ยอดใหม่ของ${row.label} เป็นบาท ทศนิยมไม่เกิน 2 ตำแหน่ง`, field: `gross_${row.id}` };
    if (credit === null) return { why: `ใส่เครดิตของ${row.label} เป็นบาท ทศนิยมไม่เกิน 2 ตำแหน่ง`, field: `credit_${row.id}` };
    if (BigInt(credit) > BigInt(gross)) return { why: `เครดิตของ${row.label} มากกว่ายอดใหม่`, field: `credit_${row.id}` };
  }
  return null;
}
export function amendTotals(rows: AmendRow[]): { total: string; change: string } | null {
  const gross = rows.map(row => typedCents(row.gross));
  if (gross.some(value => value === null)) return null;
  const total = sum(gross as string[]);
  return { total: total.toString(), change: (total - sum(rows.map(row => row.oldGross))).toString() };
}
