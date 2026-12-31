import { z } from "zod";
import { parseMoney } from "./money";
import type { SalesCase } from "./models";

// The billing note for work outside the contract (TV-1): what it may hold, its number, and when it may be issued.
// The database checks the same limits again (sales_billing_note_payload).

const text = (min: number, max: number) => z.string().trim().min(min).max(max);
export const maxItems = 20;
export const accountLimits = { bank: 100, account_name: 200, account_number: 40 } as const;
export const paymentContactMax = 200;

export const paymentAccountsSchema = z.object({ bank: text(1, 100), account_name: text(1, 200), account_number: text(1, 40) }).array().max(6);
export type PaymentAccount = z.infer<typeof paymentAccountsSchema>[number];

/** The company takes money at these banks only, one account each. Their logo and colour are on the paper (public/brand/banks). */
export const knownBanks = [
  { key: "bbl", name: "ธนาคารกรุงเทพ", starts: "กรุงเทพ" }, { key: "bay", name: "ธนาคารกรุงศรีอยุธยา", starts: "กรุงศรี" },
  { key: "scb", name: "ธนาคารไทยพาณิชย์", starts: "ไทยพาณิชย์" }, { key: "kbank", name: "ธนาคารกสิกรไทย", starts: "กสิกร" },
] as const;
/** Only the start of the name counts: a branch called กรุงเทพ must not bring another bank's logo. */
export const bankKey = (bank: string) => {
  const name = bank.trim().replace(/^(ธนาคาร|ธ\.)\s*/, "");
  return knownBanks.find(({ starts }) => name.startsWith(starts))?.key;
};
/** What may be saved. The database allows more, so another bank needs no migration: only a logo and a line in knownBanks. */
export const companyAccountsSchema = paymentAccountsSchema.min(1).refine(accounts => accounts.every(({ bank }, index) =>
  knownBanks.some(({ name }) => name === bank) && accounts.findIndex(account => account.bank === bank) === index));

const numberPattern = /^INV(\d{2})-(\d{4})$/;
const instalment = z.number().int().min(1).max(99).nullable();
const itemSchema = z.object({ title: text(1, 200), detail: text(0, 1000), amount_cents: z.string().regex(/^[1-9]\d{0,14}$/), remark: text(0, 200) });
const fields = z.object({
  category: text(0, 100), instalment_from: instalment, instalment_to: instalment, items: itemSchema.array().min(1).max(maxItems),
  payment_condition: text(1, 300), seller_name: text(0, 200), seller_phone: text(0, 40),
});
export type BillingNoteItem = z.infer<typeof itemSchema>;
/** What is sent to be issued. The total is not part of it: the database works it out. */
export const billingNoteInputSchema = fields.extend({ number: z.string().refine(value => parseBillingNoteNumber(value) !== null), payment_contact: text(0, paymentContactMax) })
  .refine(({ instalment_from: from, instalment_to: to }) => from === null ? to === null : to !== null && from <= to);
export type BillingNoteInput = z.infer<typeof billingNoteInputSchema>;
/** What an issued note keeps. */
export const billingNotePayloadSchema = fields.extend({ amount_cents: z.string().regex(/^\d+$/), biller_name: z.string() });
export type BillingNotePayload = z.infer<typeof billingNotePayloadSchema>;
export const nextBillingNoteSchema = z.object({ year: z.string().regex(/^\d{2}$/), next: z.number().int().positive().nullable() });

export const formatBillingNoteSequence = (sequence: number) => String(sequence).padStart(4, "0");
export const formatBillingNoteNumber = (year: string, sequence: number) => `INV${year}-${formatBillingNoteSequence(sequence)}`;
export function parseBillingNoteNumber(value: string): { year: string; sequence: number } | null {
  const [, year, digits] = numberPattern.exec(value) ?? [];
  return year && Number(digits) > 0 ? { year, sequence: Number(digits) } : null;
}

/** The page that keeps the company and its accounts. With a project, that page shows the way back to its billing notes. */
export const issuerSettingsHref = (brand: SalesCase["brand"], caseId?: string) => `/sales/settings/issuers?brand=${brand}${caseId ? `&case=${caseId}` : ""}` as const;

/** The form as it is typed: every place is text. */
export type BillingNoteItemDraft = Record<"title" | "detail" | "amount" | "remark", string>;
export type BillingNoteDraft = Record<"sequence" | "category" | "instalment_from" | "instalment_to" | "payment_condition" | "seller_name" | "seller_phone" | "payment_contact", string> & { items: BillingNoteItemDraft[] };
export const blankItem: BillingNoteItemDraft = { title: "", detail: "", amount: "", remark: "" };
export const startBillingNote = (next: number | null, seller: string | undefined, contact = ""): BillingNoteDraft => ({
  sequence: next === null ? "" : formatBillingNoteSequence(next), category: "รับสร้างบ้าน", instalment_from: "", instalment_to: "",
  payment_condition: "ชำระ ณ วันที่ได้รับใบวางบิล", seller_name: seller ?? "", seller_phone: "", payment_contact: contact, items: [blankItem],
});

/** Cents of an amount being typed, or null while it is blank, zero or not an amount. */
export function itemCents(amount: string): string | null {
  try {
    const cents = parseMoney(amount);
    return /^[1-9]\d{0,14}$/.test(cents) ? cents : null;
  } catch { return null; }
}
/** The sum of the amounts that can be read so far. */
export const billingNoteTotal = (items: Pick<BillingNoteItemDraft, "amount">[]) =>
  items.reduce((sum, item) => sum + BigInt(itemCents(item.amount) ?? "0"), BigInt(0)).toString();

const sequenceOf = (typed: string) => /^\d{1,4}$/.test(typed.trim()) && Number(typed) > 0 ? Number(typed) : null;
const instalmentOf = (typed: string) => /^[1-9]\d?$/.test(typed.trim()) ? Number(typed) : null;

/** The places that stop the note from being issued, in the order they stand on the paper. `id` is the place on the paper. */
export function billingNoteProblems(draft: BillingNoteDraft): { id: string; label: string }[] {
  const { instalment_from: from, instalment_to: to } = draft, places: { id: string; label: string }[] = [];
  const need = (isWrong: boolean, id: string, label: string) => { if (isWrong) places.push({ id, label }); };
  need(sequenceOf(draft.sequence) === null, "note-sequence", "เลขที่");
  const hasRange = !!from.trim() || !!to.trim(), first = instalmentOf(from), last = instalmentOf(to);
  need(hasRange && first === null, "note-instalment_from", "งวดเริ่ม");
  need(hasRange && (last === null || (first !== null && first > last)), "note-instalment_to", "งวดสุดท้าย");
  draft.items.forEach((item, index) => {
    need(!item.title.trim(), `note-title-${index}`, `รายการที่ ${index + 1}`);
    need(itemCents(item.amount) === null, `note-amount-${index}`, `จำนวนเงินรายการที่ ${index + 1}`);
  });
  need(!draft.payment_condition.trim(), "note-payment_condition", "เงื่อนไขการชำระเงิน");
  return places;
}

/** What to send, once nothing stops the draft. */
export function billingNoteInput(draft: BillingNoteDraft, year: string): BillingNoteInput | null {
  const sequence = sequenceOf(draft.sequence);
  const input = billingNoteInputSchema.safeParse({
    ...draft, number: sequence === null ? "" : formatBillingNoteNumber(year, sequence),
    instalment_from: instalmentOf(draft.instalment_from), instalment_to: instalmentOf(draft.instalment_to),
    items: draft.items.map(({ amount, ...item }) => ({ ...item, amount_cents: itemCents(amount) ?? "" })),
  });
  return billingNoteProblems(draft).length || !input.success ? null : input.data;
}

export type BillingNoteNeed = { key: "contract" | "issuer" | "accounts"; isDone: boolean };
/** The three things a project needs before a note can be issued. The card lists them; the task registry asks whether all are done. */
export function billingNoteReadiness({ status, isIssuerReady, accountCount }: { status: SalesCase["status"]; isIssuerReady: boolean; accountCount: number }): BillingNoteNeed[] {
  return [
    { key: "contract", isDone: status === "contracted" || status === "completed" },
    { key: "issuer", isDone: isIssuerReady },
    { key: "accounts", isDone: isIssuerReady && accountCount > 0 },
  ];
}
export type BillingNoteState = "cancelled" | "no-right" | "missing" | "empty" | "ready";
/** What the card says; the first that applies. */
export function billingNoteState({ status, canIssue, needs, noteCount }: { status: SalesCase["status"]; canIssue: boolean; needs: BillingNoteNeed[]; noteCount: number }): BillingNoteState {
  if (status === "cancelled") return "cancelled";
  if (!canIssue) return "no-right";
  if (needs.some(need => !need.isDone)) return "missing";
  return noteCount ? "ready" : "empty";
}
