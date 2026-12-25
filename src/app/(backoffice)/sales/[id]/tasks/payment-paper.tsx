import type { IssuerIdentity, paymentMethods } from "@/lib/sales/financial-models";
import { MoneyPaper, type PaperBrand } from "./money-paper";

/** The receipt a prepared payment will become, for the person who confirms it. */
export function PaymentPaperPreview({ brand, customerName, customerAddress, customerPhone, customerTaxId, salesperson, label, amountCents, date, method, payerName, description, receiptKind, issuer, plot, houseName, lines }: {
  brand: PaperBrand; customerName: string; customerAddress?: string; customerPhone?: string; customerTaxId?: string; salesperson?: string; label: string; amountCents: string;
  date?: string; method?: keyof typeof paymentMethods; payerName?: string; description?: string; receiptKind?: string;
  /** The company prints for both; the plot and the rows only for Taraville. */
  issuer?: IssuerIdentity | null; plot?: string | null; houseName?: string | null; lines?: { label: string; amount_cents: string }[];
}) {
  return <MoneyPaper brand={brand} isPreview notice="ตัวอย่างใบเสร็จ · ยังไม่ออกเลข · ยังไม่ยืนยันรับเงินจริง"
    issuer={issuer} customer={{ full_name: customerName, address: customerAddress, phone: customerPhone, salesperson, tax_id: customerTaxId }} isDetachedHouse plot={plot} houseName={houseName}
    label={label} description={description} amountCents={amountCents} paidDate={date} method={method} payerName={payerName}
    lines={lines} isInstalment={receiptKind === "instalment" || receiptKind === "design_fee"} />;
}
