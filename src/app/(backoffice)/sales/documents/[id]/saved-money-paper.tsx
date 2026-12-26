import type { ReactNode } from "react";
import { z } from "zod";
import { documentSchema, paymentKinds, type SavedDocument } from "@/lib/sales/financial-models";
import { MoneyPaper } from "../../[id]/tasks/money-paper";
import type { PaperWord } from "./paper-word";

const cents = z.string().regex(/^\d+$/);
const invoiceSchema = z.object({ label: z.string(), gross_cents: cents, credit_cents: cents, net_cents: cents, due_date: z.string(), credit_settled: z.boolean(),
  received_cents: cents.optional(), lines: z.object({ label: z.string(), amount_cents: cents }).array().nullish(),
  acceptance_date: z.iso.date().nullish(), payment_due_days: z.literal(30).nullish() });
export const readReceipt = (doc: SavedDocument) => documentSchema.shape.payload.parse(doc.payload);
export const readInvoice = (doc: SavedDocument) => invoiceSchema.parse(doc.payload);

/** What the receipt and the invoice of a saved document share. */
const headOf = (doc: SavedDocument) => ({ brand: doc.issuer_snapshot.brand, issuer: doc.issuer_snapshot, customer: doc.customer_snapshot,
  plot: doc.plot, houseName: doc.house_name, number: doc.number, date: doc.document_date,
  isDetachedHouse: doc.payload.building_type === "detached_house" });

/** `payload` is given by the page that corrects the receipt, to show the one that replaces it. */
export function SavedReceipt({ doc, payload = readReceipt(doc), ...preview }: { doc: SavedDocument; payload?: ReturnType<typeof readReceipt>; isPreview?: boolean; notice?: string; word?: PaperWord }) {
  return <MoneyPaper {...headOf(doc)} {...preview} lines={doc.lines}
    paidDate={payload.paid_date} method={payload.method} payerName={payload.payer_name} receiverName={payload.confirmed_by_name}
    amountCents={payload.amount_cents} label={paymentKinds[payload.kind]} description={payload.description}
    isInstalment={payload.kind === "instalment" || payload.kind === "design_fee"}
    replacement={payload.replaces_number ? `ออกแทนใบเสร็จเลขที่ ${payload.replaces_number}${payload.replacement_reason ? ` · ${payload.replacement_reason}` : ""}` : undefined} />;
}

export function SavedInvoice({ doc, isPreview, children }: { doc: SavedDocument; isPreview?: boolean; children?: ReactNode }) {
  const invoice = readInvoice(doc);
  return <MoneyPaper {...headOf(doc)} isPreview={isPreview} lines={invoice.lines} amountCents={invoice.net_cents} label={invoice.label} isInstalment
    invoice={{ dueDate: invoice.due_date, grossCents: invoice.gross_cents, creditCents: invoice.credit_cents, receivedCents: invoice.received_cents,
      acceptanceDate: invoice.payment_due_days === 30 ? invoice.acceptance_date ?? undefined : undefined, isCreditSettled: invoice.credit_settled }}>
    {children}
  </MoneyPaper>;
}
