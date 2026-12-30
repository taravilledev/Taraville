import { z } from "zod";
import { paymentAccountsSchema } from "./billing-note";
import { brandSchema, customerSnapshotSchema } from "./models";

const cents = z.string().regex(/^\d+$/);
export const designBillSchema = z.object({ id: z.uuid(), position: z.number().int().min(1).max(3), label: z.string(),
  amount_cents: cents, due_date: z.iso.date(), document_id: z.uuid(), state: z.enum(["issued", "cancelled"]),
  pending_id: z.uuid().nullable(), receipt_document_id: z.uuid().nullable(), received_cents: cents, pending_cents: cents,
  has_confirmed_payment: z.boolean() });
export const paymentKinds = { design_fee: "ค่าออกแบบ", booking: "เงินจอง", instalment: "ค่างวด", unallocated: "เงินเข้าที่ยังไม่ระบุงวด" };
export const paymentMethods = { cash: "เงินสด", transfer: "โอนเงิน", cheque: "เช็คที่เรียกเก็บแล้ว" };
// Where customers pay a billing note: from 20270115100000.
const paymentPlaces = { payment_accounts: paymentAccountsSchema.default([]), payment_contact: z.string().default("") };
const issuerIdentitySchema = z.object({ legal_name: z.string(), address: z.string(), tax_id: z.string(), contact: z.string(), ...paymentPlaces });
export type IssuerIdentity = z.infer<typeof issuerIdentitySchema>;
export const financialSchema = z.object({
  plot: z.string().nullish(), issuer: issuerIdentitySchema.nullish(), // nullish: from 20261230100000
  house_name: z.string().nullish(), settlement_outdated: z.boolean().nullish(), // from 20270106100000
  case_id: z.uuid(), version: z.number().int().positive(), issuer_ready: z.boolean(), can_change_design: z.boolean(),
  design_plan: z.object({ tier: z.string(), usable_area: z.string().nullable(), total_cents: cents,
    instalments: cents.array().length(3), note: z.string() }).nullable(),
  design_bills: designBillSchema.array().default([]),
  design_legacy_received_cents: cents.default("0"),
  design_legacy_has_payments: z.boolean().default(false),
  pending: z.object({ id: z.uuid(), kind: z.enum(["design_fee", "booking", "instalment", "unallocated"]),
    amount_cents: cents, method: z.enum(["cash", "transfer", "cheque"]), paid_date: z.string(), payer_name: z.string(),
    description: z.string(), proof_path: z.string().nullable(), is_transfer: z.boolean().optional(), clears_first: z.enum(["house", "charges"]).nullish() }).array(),
  payments: z.object({ id: z.uuid(), kind: z.string(), amount_cents: cents, method: z.string(), paid_date: z.string(),
    payer_name: z.string(), totals: z.record(z.string(), z.string()) }).array(),
  documents: z.object({ id: z.uuid(), kind: z.string(), number: z.string().nullable(), state: z.string(),
    document_date: z.string(), amount_cents: cents.nullable(), booking_cents: cents.nullish(),
    first_item_title: z.string().nullish(), item_count: z.number().int().nullish() }).array(), // of a billing note
});
export const issuerSchema = z.object({ brand: brandSchema, legal_name: z.string(), address: z.string(), tax_id: z.string(),
  contact: z.string(), signer_name: z.string().default(""), address_parts: z.record(z.string(), z.string()).optional(), contract_text: z.string(), contract_text_approved: z.boolean().optional(), is_synthetic: z.boolean(), version: z.number().int().positive(), ...paymentPlaces });
export const documentSchema = z.object({ id: z.uuid(), case_id: z.uuid(), kind: z.string(), number: z.string().nullable(),
  revision: z.number().int(), state: z.string(), document_date: z.string(),
  customer_snapshot: customerSnapshotSchema,
  issuer_snapshot: z.object({ legal_name: z.string(), address: z.string(), tax_id: z.string(), contact: z.string(), signer_name: z.string().default(""), brand: brandSchema, ...paymentPlaces }),
  payload: z.object({ is_synthetic: z.boolean(), amount_cents: cents, kind: z.enum(["design_fee", "booking", "instalment", "unallocated"]),
    method: z.enum(["cash", "transfer", "cheque"]), paid_date: z.string(), payer_name: z.string(), description: z.string(), confirmed_by_name: z.string(),
    replaces_number: z.string().nullish(), replacement_reason: z.string().nullish() }),
  cancelled_at: z.string().nullable(), cancel_reason: z.string().nullable(),
});
export type FinancialDetail = z.infer<typeof financialSchema>;
export const savedDocumentSchema = documentSchema.omit({ payload: true }).extend({
  payload: z.record(z.string(), z.unknown()),
  plot: z.string().nullish(), // receipts and invoices, from 20261230100000
  house_name: z.string().nullish(), is_outdated: z.boolean().nullish(), // from 20270106100000
  lines: z.object({ label: z.string(), amount_cents: cents }).array().nullish(), // what a transfer-day receipt paid for
  adjustments: z.object({ document_id: z.uuid(), number: z.string(), amount_cents: z.string().regex(/^-?\d+$/) }).array().default([]),
});
export type SavedDocument = z.infer<typeof savedDocumentSchema>;
