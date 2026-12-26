import { quotationInput, type QuotationDraft } from "@/lib/sales/quotation-draft";
import type { PaperWord } from "../../documents/[id]/paper-word";
import { QuotationPages } from "../../documents/[id]/quotation-pages";
import { quotationPlaces } from "./quotation-paper-fields";

/** The printed quotation with its places open to type. */
export function QuotationSheet({ draft, onChange, wrong, isDesignFree, issuerName, word }: {
  draft: QuotationDraft; onChange: (draft: QuotationDraft) => void; wrong: Set<string>; isDesignFree?: boolean; issuerName: string; word: PaperWord;
}) {
  const input = quotationInput(draft);
  return <QuotationPages number="ยังไม่ออกเลข" issuerName={issuerName} date={draft.paper.document_date} edit={quotationPlaces(draft, onChange, wrong)} word={word}
    payload={{ ...input, paper: draft.paper, total_cents: input.total_cents ?? "0", price_set: !draft.isUnpriced, design_fee_separate: true, design_fee_free: isDesignFree }} />;
}
