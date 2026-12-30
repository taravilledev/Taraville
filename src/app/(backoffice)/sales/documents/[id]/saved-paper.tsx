import Image from "next/image";
import Link from "next/link";
import { z } from "zod";
import { Notice } from "@/components/notice";
import { adjustmentSchema } from "@/lib/sales/adjustment-draft";
import { agreementPayloadSchema } from "@/lib/sales/agreement-models";
import { formatDate } from "@/lib/sales/date";
import { paymentMethods, type SavedDocument } from "@/lib/sales/financial-models";
import { formatMoney } from "@/lib/sales/money";
import { AdjustmentPaper, adjustmentTitle, PlainPaper } from "./adjustment-paper";
import { AgreementContent } from "./agreement-content";
import { SavedBillingNote } from "./billing-note-paper";
import { BookingContractPaper, bookingPayloadSchema } from "./booking-contract-paper";
import { BookingSummaryPaper, summaryPayloadSchema } from "./booking-summary-paper";
import { ContractFormPaper } from "./contract-form-paper";
import styles from "./document.module.css";
import { PhotoContractContent } from "./photo-contract-content";
import { readSignedContract } from "./property-contract";
import { QuotationContent } from "./quotation-content";
import { QuotationPages } from "./quotation-pages";
import { instalmentsFromSchedule, saleContractPayloadSchema, SaleContractPaper } from "./sale-contract-paper";
import { readInvoice, SavedInvoice, SavedReceipt } from "./saved-money-paper";
import { SettlementPaper, settlementPayloadSchema } from "./settlement-paper";

export const isTextAddendum = (doc: SavedDocument) => doc.kind === "amendment" && !!doc.payload.text_addendum;
const refundSchema = z.object({ amount_cents: z.string().regex(/^\d+$/), reason: z.string(), method: z.enum(["cash", "transfer", "cheque"]), paid_date: z.string() });

/** The paper of any saved document, as it prints. The document page shows it alone; a task page shows it beside the form that corrects it (`isPreview`). */
export function SavedPaper({ doc, isPreview }: { doc: SavedDocument; isPreview?: boolean }) {
  const { issuer_snapshot: issuer, customer_snapshot: customer, payload, number, document_date: date } = doc;
  const head = { issuer, customer, number, date, isPreview };
  switch (doc.kind) {
    case "receipt": return <SavedReceipt doc={doc} isPreview={isPreview} />;
    case "invoice": return <SavedInvoice doc={doc} isPreview={isPreview}>{doc.adjustments.length > 0 && <InvoiceAdjustments doc={doc} netCents={readInvoice(doc).net_cents} />}</SavedInvoice>;
    case "billing_note": return <SavedBillingNote doc={doc} isPreview={isPreview} />;
    case "booking": return <BookingContractPaper booking={bookingPayloadSchema.parse(payload)} customer={customer} issuer={issuer} number={number} documentDate={date} />;
    case "summary": return <BookingSummaryPaper summary={summaryPayloadSchema.parse(payload)} customer={customer} number={number} documentDate={date} />;
    case "settlement": return <>
      {doc.is_outdated && <Notice className="mb-4 print:hidden" role="status">มีเงินเข้าหรือแก้ใบเสร็จหลังออกใบนี้ ยอดในใบจึงไม่ใช่ยอดปัจจุบัน ดูยอดล่าสุดในหน้างานขายก่อนส่งให้ลูกค้า</Notice>}
      <SettlementPaper settlement={settlementPayloadSchema.parse(payload)} customer={customer} number={number} documentDate={date} />
    </>;
    case "refund": {
      const refund = refundSchema.parse(payload);
      return <PlainPaper {...head} title="เอกสารจ่ายคืนเงิน">
        <p className={styles.content}>{refund.reason}</p><p><strong>จ่ายคืน {formatMoney(refund.amount_cents)} บาท</strong></p><p>วันที่จ่ายคืน {formatDate(refund.paid_date)} · {paymentMethods[refund.method]}</p><p>อ้างอิงการรับเงินและการอนุมัติคืนเงินที่บันทึกไว้ในระบบ</p>
      </PlainPaper>;
    }
    case "closeout": return <AdjustmentPaper {...head} title={adjustmentTitle("closeout", issuer.brand)} adjustment={adjustmentSchema.parse(payload)} />;
    case "amendment": if (!isTextAddendum(doc)) return <AdjustmentPaper {...head} title={adjustmentTitle("amendment", issuer.brand)} adjustment={adjustmentSchema.parse(payload)} />;
  }
  return <AgreementPaper doc={doc} isPreview={isPreview} />;
}

/** Quotations, contracts and the text added to a contract. The newer ones have their own sheets; older ones print on the plain paper. */
function AgreementPaper({ doc, isPreview }: { doc: SavedDocument; isPreview?: boolean }) {
  const { issuer_snapshot: issuer, customer_snapshot: customer, number, document_date: date } = doc;
  const isAddendum = isTextAddendum(doc), isTaraville = issuer.brand === "TARAVILLE";
  const sale = doc.kind === "contract" && isTaraville ? saleContractPayloadSchema.safeParse(doc.payload).data : undefined;
  if (sale) return sale.form ? <ContractFormPaper {...readSignedContract(sale, sale.form, customer, issuer, date)} />
    : <SaleContractPaper summary={sale.summary} property={sale.property} customer={customer} issuer={issuer} contractText={sale.contract_text}
      instalments={instalmentsFromSchedule(sale.schedule)} number={number} documentDate={date} />;
  const agreement = agreementPayloadSchema.parse(doc.payload);
  const isQuotation = doc.kind === "quotation" && !isTaraville, quote = isQuotation ? agreement.paper : undefined;
  if (quote) return <QuotationPages payload={agreement} date={date} number={number} issuerName={issuer.legal_name} />;
  const isPaperContract = isAddendum || doc.kind === "contract" && !isTaraville && !!agreement.customer && !!agreement.schedule;
  if (isPaperContract && agreement.contract_paper && !isAddendum) return <PhotoContractContent payload={agreement} number={number} />;
  const title = isAddendum ? "บันทึกข้อตกลงแนบท้ายสัญญา" : doc.kind === "quotation" ? "ใบเสนอราคา" : isTaraville ? "สัญญาจะซื้อจะขาย" : "สัญญาก่อสร้าง";
  return <PlainPaper issuer={issuer} title={title} number={number} date={date} customer={customer} isPreview={isPreview}
    className={isQuotation ? styles.quotation : isPaperContract ? styles.contractDocument : undefined} addressLabel={isQuotation ? "ที่อยู่ลูกค้า" : undefined}
    logo={isQuotation && <Image className={styles.quoteLogo} src="/brand/baan-kunapap-logo.jpg" alt="บ้านคุณภาพ" width={100} height={76} />}
    more={isQuotation && <><p><strong>สถานที่ก่อสร้าง</strong> —</p><p><strong>ฝ่ายขาย</strong> {customer.salesperson || "—"}</p></>}>
    {isQuotation ? <QuotationContent payload={agreement} date={date} />
      : <AgreementContent payload={{ ...agreement, ...(isAddendum && !agreement.customer ? { customer: { full_name: customer.full_name, phone: customer.phone, site_address: "" } } : {}) }} number={number} />}
    {!isPaperContract && <div className={styles.signatures}><div><p>{isTaraville ? "ผู้ซื้อ" : "ผู้ว่าจ้าง / ลูกค้า"}</p><p>________________________</p><p>{customer.full_name}</p></div><div><p>{isTaraville ? "ผู้ขาย" : "ผู้รับจ้าง / บริษัท"}</p><p>________________________</p><p>{issuer.legal_name}</p></div></div>}
  </PlainPaper>;
}

function InvoiceAdjustments({ doc, netCents }: { doc: SavedDocument; netCents: string }) {
  return <section className={styles.invoiceAdjustments}>
    <h3>การปรับยอดตามข้อตกลงภายหลัง</h3>
    <ul>{doc.adjustments.map(item => <li key={item.document_id}>
      <Link href={`/sales/documents/${item.document_id}`} prefetch={false}>{item.number}</Link>
      {" · "}{item.amount_cents.startsWith("-") ? "ลดยอด " : "เพิ่มยอด "}{formatMoney(item.amount_cents.replace(/^-/, ""))} บาท
    </li>)}</ul>
    <p>ยอดสุทธิหลังปรับ {formatMoney(doc.adjustments.reduce((total, item) => total + BigInt(item.amount_cents), BigInt(netCents)).toString())} บาท</p>
  </section>;
}
