import { z } from "zod";
import { addMonths, formatDate } from "@/lib/sales/date";
import { contractFormSchema } from "@/lib/sales/contract-form";
import { splitClauses } from "@/lib/sales/contract-clauses";
import { downInstalments } from "@/lib/sales/money";
import { summaryPayloadSchema, type SummaryPayload } from "./booking-summary-paper";
import { addCents, Amount, baht, BuyerParty, type ContractIssuer, type CustomerSnapshot, Fill, MissingNotice, type Property, PropertyClause,
  propertySchema, SellerParty, SignLines } from "./contract-parts";
import styles from "./booking-summary-paper.module.css";

export type DownInstalments = { count: number; each: string; last: string };
// What the signed Taraville contract stored (ADR 0089); the schedule is what was signed. One filled in on the paper also has its form (ADR 0093).
export const saleContractPayloadSchema = z.object({ summary: summaryPayloadSchema, property: propertySchema.nullish(), contract_text: z.string(),
  form: contractFormSchema.nullish(), seller_address: z.record(z.string(), z.string()).nullish(),
  schedule: z.object({ label: z.string(), gross_cents: z.string() }).array() });
/** Signed contract: the down-payment rows of its schedule. */
export function instalmentsFromSchedule(schedule: { label: string; gross_cents: string }[]): DownInstalments | null {
  const rows = schedule.filter(row => row.label.startsWith("เงินดาวน์งวด"));
  return rows.length ? { count: rows.length, each: rows[0].gross_cents, last: rows[rows.length - 1].gross_cents } : null;
}
/** Preview before signing: the summary's down payment split into its instalment count. */
export function instalmentsFromSummary(summary: SummaryPayload): DownInstalments | null {
  if (!summary.down_cents || summary.down_cents === "0" || !summary.down_count) return null;
  return { count: summary.down_count, ...downInstalments(summary.down_cents, summary.down_count) };
}
const lines = (text: string) => text.split("\n").map(line => line.trim()).filter(Boolean);

/** The company's 3-page sale contract (ADR 0089): clauses 1–3.7 from the sale, 4–13 from the company's standard contract text. */
export function SaleContractPaper({ summary, property, customer, issuer, contractText, instalments, number, documentDate }: {
  summary: SummaryPayload; property: Property | null | undefined; customer: CustomerSnapshot; issuer: ContractIssuer; contractText: string;
  instalments: DownInstalments | null; number: string | null; documentDate: string;
}) {
  const model = typeof summary.details.model === "string" ? summary.details.model : "";
  const usable = summary.house?.usable_area_m2 ?? (typeof summary.details.usable_area === "string" ? summary.details.usable_area : null);
  const first = summary.down_date ?? null;
  const shown = instalments ? Math.min(instalments.count, 4) : 0;
  const amountOf = (position: number) => instalments && position === instalments.count ? instalments.last : instalments?.each;
  const terms = [...lines(summary.conditions), ...lines(summary.freebies)];
  return <>
    <MissingNotice customer={customer} issuer={issuer} property={property} documentDate={documentDate} />
    {!contractText.trim() && <p className={styles.missing} role="status">ยังไม่มีข้อความสัญญามาตรฐาน (ข้อ 4–13) ในหน้าตั้งค่าบริษัท</p>}
    <article className={`${styles.paper} ${styles.contract}`}>
      <h1 className={styles.title}>สัญญาจะซื้อจะขายที่ดินพร้อมสิ่งปลูกสร้าง</h1>
      <p className={styles.meta}>ทำที่ {summary.development}<br />วันที่ {formatDate(documentDate)}<br />เลขที่ {number ?? "ฉบับพิมพ์ก่อนลงนาม"}</p>
      <SellerParty issuer={issuer} role="ผู้จะขาย" />
      <BuyerParty customer={customer} documentDate={documentDate} role="ผู้จะซื้อ" />
      <p className={styles.indent}>ทั้งสองฝ่ายตกลงทำสัญญาจะซื้อจะขายที่ดินพร้อมสิ่งปลูกสร้าง ซึ่งต่อไปในสัญญานี้เรียกว่า “ทรัพย์สิน” คือ</p>
      <PropertyClause property={property} development={summary.development} plot={summary.plot} model={model} usableArea={usable == null ? null : String(usable)} />
      <p><strong>ข้อ 2.</strong> ราคาทรัพย์สินตามข้อ 1. เป็นจำนวนเงินทั้งสิ้น <Amount cents={summary.total_cents} />
        {" "}เนื้อที่เพิ่ม-ลดตารางวาละ <Fill value={baht(property?.land_price_per_wah_cents)} /> บาท</p>
      <p><strong>ข้อ 3.</strong> การชำระเงินค่าทรัพย์สินดังกล่าวตามข้อ 1. และข้อ 2. นั้น ผู้จะซื้อตกลงชำระให้แก่ผู้จะขาย ดังนี้</p>
      <p className={styles.indent}>3.1 ผู้จะซื้อตกลงชำระเงินดาวน์รวมทั้งสิ้น <Amount cents={addCents(summary.booking_cents, summary.contract_cents, summary.down_cents)} /></p>
      <p className={styles.indent}>3.2 ซึ่งผู้จะซื้อได้ชำระเงินให้แก่ผู้จะขายแล้วในวันจองเป็นเงิน <Amount cents={summary.booking_cents} /></p>
      <p className={styles.indent}>3.3 ในวันทำสัญญานี้ผู้จะซื้อได้ชำระเงินให้แก่ผู้จะขายอีกเป็นจำนวนเงิน <Amount cents={summary.contract_cents} /></p>
      <p className={styles.indent}>3.4 รวมเป็นเงินที่ได้ชำระแล้ว <Amount cents={addCents(summary.booking_cents, summary.contract_cents)} /></p>
      <p className={styles.indent}>3.5 เงินดาวน์ส่วนที่เหลือค้างชำระอีกจำนวน <Amount cents={summary.down_cents || "0"} />
        {instalments && <> ผู้จะซื้อตกลงผ่อนชำระอีก <strong>{instalments.count}</strong> งวด โดยชำระทุกวันที่ <Fill value={first ? Number(first.slice(8, 10)) : null} /> ของเดือน</>}</p>
      {Array.from({ length: shown }, (_, index) => <p key={index} className={styles.indent}>
        งวดที่ {index + 1} ชำระภายในวันที่ <Fill value={first ? formatDate(addMonths(first, index)) : null} /> จำนวนเงิน <Amount cents={amountOf(index + 1)} />
      </p>)}
      {instalments && instalments.count > 4 && <p className={styles.indent}>งวดถัดไปชำระเป็นเงินงวดละ <Amount cents={instalments.each} /> จนครบงวดตามสัญญา
        {instalments.last !== instalments.each && <> (งวดสุดท้าย {baht(instalments.last)} บาท)</>}</p>}
      <p className={styles.indent}>3.6 ชำระเงินส่วนที่เหลือจากการชำระเงินดาวน์เป็นจำนวน <Amount cents={summary.balance_cents} /> ชำระในวันที่โอนกรรมสิทธิ์ที่ดิน</p>
      <div className={styles.indent}>3.7 {terms.length ? <ol className={styles.terms}>{terms.map((term, index) => <li key={index}>{term}</li>)}</ol>
        : <span className={`${styles.blank} ${styles.blankWide}`} />}</div>
      <ol className={styles.standardText} start={4}>{splitClauses(contractText).map((clause, index) => <li key={index}>{clause}</li>)}</ol>
      <p className={`${styles.indent} ${styles.closing}`}>สัญญานี้ทำขึ้นเป็น 2 ฉบับ มีข้อความถูกต้องตรงกัน คู่สัญญาทั้งสองฝ่ายได้อ่านและเข้าใจข้อความในสัญญาฉบับนี้โดยตลอดแล้ว
        เห็นว่าถูกต้องตรงตามความประสงค์ จึงได้ลงลายมือชื่อไว้เป็นหลักฐานต่อหน้าพยานและเก็บสัญญาไว้ฝ่ายละหนึ่งฉบับ</p>
      <SignLines rows={[["ผู้จะซื้อ", customer.full_name], ["ผู้จะขาย", issuer.signer_name], ["พยาน", ""], ["พยาน", ""], ["ผู้พิมพ์", customer.salesperson]]} />
    </article>
  </>;
}
