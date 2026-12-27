import { z } from "zod";
import { contractFormSchema, paperValues } from "@/lib/sales/contract-form";
import { customerSnapshotSchema } from "@/lib/sales/models";
import { summaryPayloadSchema } from "./booking-summary-paper";
import { sellerSchema, type PaperFacts, type PaperSource } from "./contract-form-paper";
import { propertySchema } from "./contract-parts";
import { instalmentsFromSchedule, instalmentsFromSummary, type saleContractPayloadSchema } from "./sale-contract-paper";

// What the sale contract says now, before it is signed (ADR 0093). `needs` is what to redo before it can be printed, and `printed` is the
// contract as it last went to the printer, which is what signing stores (ADR 0101).
const propertyContractSchema = z.object({ document_date: z.iso.date(), summary: summaryPayloadSchema, summary_id: z.uuid().nullable(),
  needs: z.enum(["summary", "booking", "money"]).nullable(), form: contractFormSchema.nullable(),
  unit: z.object({ id: z.uuid(), version: z.number().int().positive(), can_edit: z.boolean() }), property: propertySchema.nullable(),
  customer_snapshot: customerSnapshotSchema, issuer: sellerSchema, contract_text: z.string(),
  printed: z.object({ at: z.string().nullable(), is_stale: z.boolean(), contract_text: z.string(), issuer: sellerSchema, property: propertySchema }).nullable() });

/** `at` is null for a contract printed before the system kept prints. `isStale`: a value of this sale changed after printing. `changed`: what every contract shares and has changed since. */
export type PrintedContract = { at: string | null; isStale: boolean; facts: PaperFacts; changed: PaperSource[] };
const projectOf = (property: PaperFacts["property"]) => [property?.location, property?.land_price_per_wah_cents];
const isSame = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);

export function readPropertyContract(data: unknown) {
  const contract = propertyContractSchema.parse(data);
  const { summary, property, customer_snapshot: customer } = contract;
  const facts: PaperFacts = { summary, property, seller: contract.issuer, contractText: contract.contract_text, buyerAddress: customer.address, instalments: instalmentsFromSummary(summary) };
  const kept = contract.printed, printedFacts = kept && { ...facts, contractText: kept.contract_text, seller: kept.issuer, property: kept.property };
  const printed: PrintedContract | null = kept && printedFacts && { at: kept.at, isStale: kept.is_stale, facts: printedFacts, changed: [
    ...isSame(printedFacts.contractText, facts.contractText) ? [] : ["text" as const], ...isSame(printedFacts.seller, facts.seller) ? [] : ["company" as const],
    ...isSame(projectOf(printedFacts.property), projectOf(facts.property)) ? [] : ["project" as const]] };
  return { ...contract, facts, printed, values: paperValues({ customer, property, form: contract.form, development: summary.development, today: contract.document_date }) };
}

/** The contract as it was signed; nothing on it is read from today's records. */
export function readSignedContract(signed: z.infer<typeof saleContractPayloadSchema>, form: z.infer<typeof contractFormSchema>, customer: z.infer<typeof customerSnapshotSchema>, issuer: { legal_name: string; address: string }, date: string) {
  const facts: PaperFacts = { summary: signed.summary, property: signed.property, seller: sellerSchema.parse({ ...issuer, address_parts: signed.seller_address ?? {} }),
    contractText: signed.contract_text, buyerAddress: customer.address, instalments: instalmentsFromSchedule(signed.schedule) };
  return { facts, values: paperValues({ customer, property: signed.property, form, development: signed.summary.development, today: date }) };
}
