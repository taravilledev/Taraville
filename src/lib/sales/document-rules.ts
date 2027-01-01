import type { AgreementDetail } from "./agreement-models";

type Payload = AgreementDetail["documents"][number]["payload"];

export const isLive = (state: string) => ["draft", "awaiting_signature", "signed"].includes(state);

/** The contract a project works with now. The index sales_documents_one_live_contract allows only one. */
export const liveContract = <T extends { kind: string; state: string }>(documents: T[]) => documents.findLast(doc => doc.kind === "contract" && isLive(doc.state));

/** A quotation with a real price, not an estimate without one. */
export const hasPrice = ({ price_set, total_cents }: Pick<Payload, "price_set" | "total_cents">) => price_set !== false && BigInt(total_cents ?? "0") > BigInt(0);
