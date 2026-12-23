import { z } from "zod";
import { contractFormSchema, paperValues } from "@/lib/sales/contract-form";
import { customerSnapshotSchema } from "@/lib/sales/models";
import { summaryPayloadSchema } from "./booking-summary-paper";
import { sellerSchema, type PaperFacts } from "./contract-form-paper";
import { propertySchema } from "./contract-parts";
import { instalmentsFromSchedule, instalmentsFromSummary, type saleContractPayloadSchema } from "./sale-contract-paper";

// What the sale contract says now, before it is signed (ADR 0093). `needs` is what to redo before it can be printed.
const propertyContractSchema = z.object({ document_date: z.iso.date(), summary: summaryPayloadSchema, summary_id: z.uuid().nullable(),
  needs: z.enum(["summary", "booking", "money"]).nullable(), form: contractFormSchema.nullable(),
  unit: z.object({ id: z.uuid(), version: z.number().int().positive(), can_edit: z.boolean() }), property: propertySchema.nullable(),
  customer_snapshot: customerSnapshotSchema, issuer: sellerSchema, contract_text: z.string() });

export function readPropertyContract(data: unknown) {
  const contract = propertyContractSchema.parse(data);
  const { summary, property, customer_snapshot: customer } = contract;
  const facts: PaperFacts = { summary, property, seller: contract.issuer, contractText: contract.contract_text, buyerAddress: customer.address, instalments: instalmentsFromSummary(summary) };
  return { ...contract, facts, values: paperValues({ customer, property, form: contract.form, development: summary.development, today: contract.document_date }) };
}

/** The contract as it was signed; nothing on it is read from today's records. */
export function readSignedContract(signed: z.infer<typeof saleContractPayloadSchema>, form: z.infer<typeof contractFormSchema>, customer: z.infer<typeof customerSnapshotSchema>, issuer: { legal_name: string; address: string }, date: string) {
  const facts: PaperFacts = { summary: signed.summary, property: signed.property, seller: sellerSchema.parse({ ...issuer, address_parts: signed.seller_address ?? {} }),
    contractText: signed.contract_text, buyerAddress: customer.address, instalments: instalmentsFromSchedule(signed.schedule) };
  return { facts, values: paperValues({ customer, property: signed.property, form, development: signed.summary.development, today: date }) };
}
