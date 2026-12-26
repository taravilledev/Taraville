import { z } from "zod";
import { formatDate } from "@/lib/sales/date";
import { summaryPayloadSchema } from "./booking-summary-paper";
import { addCents, Amount, baht, BuyerParty, type ContractIssuer, type CustomerSnapshot, Fill, MissingNotice, PropertyClause, propertySchema,
  SellerParty, SignLines } from "./contract-parts";
import { asPrinted, type PaperWord } from "./paper-word";
import styles from "./booking-summary-paper.module.css";

// Plot and project facts copied when the reservation was confirmed (ADR 0088).
export const bookingPayloadSchema = summaryPayloadSchema.extend({ property: propertySchema.nullish() });
export type BookingPayload = z.infer<typeof bookingPayloadSchema>;

export function BookingContractPaper({ booking, customer, issuer, number, documentDate, word = asPrinted }: {
  booking: BookingPayload; customer: CustomerSnapshot; issuer: ContractIssuer; number: string | null; documentDate: string; word?: PaperWord;
}) {
  const property = booking.property;
  const model = typeof booking.details.model === "string" ? booking.details.model : "";
  return <>
    {word === asPrinted && <MissingNotice customer={customer} issuer={issuer} property={property} documentDate={documentDate} />}
    <article className={`${styles.paper} ${styles.contract} ${styles.booking}`}>
      <h1 className={styles.title}>สัญญาจอง</h1>
      <p className={styles.meta}>ทำที่ {word("project", "name", booking.development)}<br />วันที่ {formatDate(documentDate)}<br />เลขที่ {number ?? "ยังไม่ออกเลข"}</p>
      <SellerParty issuer={issuer} role="ผู้รับจอง" word={word} />
      <BuyerParty customer={customer} documentDate={documentDate} role="ผู้จอง" word={word} />
      <p className={styles.indent}>ทั้งสองฝ่ายตกลงทำสัญญาจอง ซึ่งต่อไปในสัญญานี้เรียกว่า “ทรัพย์สิน” ดังนี้</p>
      <PropertyClause property={property} development={booking.development} plot={booking.plot} model={model} word={word} />
      <p><strong>ข้อ 2.</strong> ราคาทรัพย์สินตามข้อ 1. เป็นจำนวนเงินทั้งสิ้น {word("sale", "list_price", <Amount cents={booking.total_cents} />)}
        {" "}ที่ดินเพิ่ม-ลดตารางวาละ {word("project", "land_price_per_wah", <Fill value={baht(property?.land_price_per_wah_cents)} />)} บาท</p>
      <p><strong>ข้อ 3.</strong> การชำระเงินดังกล่าวตามข้อ 1. และข้อ 2. นั้น ผู้จองตกลงชำระให้แก่ผู้รับจอง ดังนี้</p>
      {/* ADR 0089 decision 2: the total down includes the booking and contract-day money. */}
      <p className={styles.indent}>3.1 ผู้จองตกลงชำระเงินดาวน์รวมทั้งสิ้น {word("summary", "down", <Amount cents={addCents(booking.booking_cents, booking.contract_cents, booking.down_cents)} />)}</p>
      <p className={styles.indent}>3.2 ซึ่งผู้จองได้ชำระเงินให้แก่ผู้รับจองแล้วในวันจองเป็นเงิน {word("summary", "booking", <Amount cents={booking.booking_cents} />)}</p>
      <p className={styles.indent}>3.3 ผู้รับจองมีความประสงค์จะขายที่ดินพร้อมสิ่งปลูกสร้างแปลงดังกล่าวในสัญญาข้อ 1. ให้กับผู้จอง โดยคู่สัญญาทั้งสองฝ่าย
        ตกลงจะทำสัญญาจะซื้อจะขายที่ดินพร้อมสิ่งปลูกสร้างและชำระเงินในการทำสัญญาดังกล่าว เป็นจำนวนเงิน {word("summary", "contract", <Amount cents={booking.contract_cents} />)}
        {" "}ภายในวันที่ {word("summary", "contract_date", <Fill value={booking.contract_date ? formatDate(booking.contract_date) : null} />)}</p>
      <p className={styles.indent}>3.4 และเมื่อได้ทำสัญญาจะซื้อจะขายกันแล้ว ผู้จองและผู้รับจองตกลงให้ถือเอาเงินค่าจองที่ผู้จองได้ชำระตามข้อ 3.2
        เป็นส่วนหนึ่งของราคาทรัพย์สินตามข้อ 2</p>
      <p><strong>ข้อ 4.</strong> หาก “ผู้จอง” ผิดสัญญาไม่มาดำเนินการหรือไม่สามารถทำสัญญาจะซื้อจะขายทรัพย์สินตามข้อ 1. กับ “ผู้รับจอง”
        ตามกำหนดเวลาในข้อ 3.3 ถือว่า “ผู้จอง” สละสิทธิ์ในการซื้อทรัพย์สินแปลงดังกล่าวในข้อ 1. และยินยอมให้ “ผู้รับจอง” ริบเงินที่ได้ชำระไว้แล้วทั้งสิ้น</p>
      <p className={`${styles.indent} ${styles.closing}`}>สัญญานี้ทำขึ้นเป็น 2 ฉบับ มีข้อความถูกต้องตรงกัน คู่สัญญาทั้งสองฝ่ายได้อ่านและเข้าใจข้อความในสัญญาฉบับนี้โดยตลอดแล้ว
        เห็นว่าถูกต้องตรงตามความประสงค์ จึงได้ลงลายมือชื่อไว้เป็นหลักฐานต่อหน้าพยาน และเก็บสัญญาไว้ฝ่ายละหนึ่งฉบับ</p>
      <SignLines rows={[["ผู้จอง", customer.full_name], ["ผู้รับจอง", issuer.signer_name], ["พยาน", ""], ["พยาน", ""]]} />
    </article>
  </>;
}
