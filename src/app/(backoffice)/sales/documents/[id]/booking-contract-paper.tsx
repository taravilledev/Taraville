import { z } from "zod";
import { formatMoney } from "@/lib/sales/money";
import { ageOn, formatDate } from "@/lib/sales/date";
import type { customerSnapshotSchema } from "@/lib/sales/models";
import { summaryPayloadSchema } from "./booking-summary-paper";
import { contractMoneyText } from "./contract-money-text";
import styles from "./booking-summary-paper.module.css";

type CustomerSnapshot = z.infer<typeof customerSnapshotSchema>;
type Issuer = { legal_name: string; address: string; tax_id: string; signer_name: string };

// Plot and project facts copied when the reservation was confirmed (ADR 0088); older contracts have none and print blanks.
export const bookingPayloadSchema = summaryPayloadSchema.extend({
  property: z.object({ deed_no: z.string(), house_no: z.string(), moo: z.string(), land_area: z.string(),
    location: z.record(z.string(), z.string()), land_price_per_wah_cents: z.string().nullable() }).nullish(),
});
export type BookingPayload = z.infer<typeof bookingPayloadSchema>;

/** A missing fact prints as a dotted line to fill in by hand (ADR 0088 decision 5). */
function Fill({ value, wide }: { value?: string | number | null; wide?: boolean }) {
  return value != null && value !== "" ? <strong>{value}</strong> : <span className={wide ? `${styles.blank} ${styles.blankWide}` : styles.blank} />;
}
const baht = (cents: string | null | undefined) => cents ? formatMoney(cents) : null;
function Amount({ cents }: { cents: string | null | undefined }) {
  return <><Fill value={baht(cents)} /> บาท ({cents ? contractMoneyText(cents) : <span className={styles.blank} />})</>;
}

export function BookingContractPaper({ booking, customer, issuer, number, documentDate }: {
  booking: BookingPayload; customer: CustomerSnapshot; issuer: Issuer; number: string | null; documentDate: string;
}) {
  const parts = customer.address_parts;
  const hasParts = !!parts && Object.values(parts).some(Boolean);
  const age = ageOn(customer.birth_date, documentDate);
  const property = booking.property;
  const location = property?.location ?? {};
  const model = typeof booking.details.model === "string" ? booking.details.model : "";
  const missing = [
    [customer.id_card_no, "เลขบัตรประชาชนลูกค้า"], [age, "วันเกิดลูกค้า"], [hasParts || customer.address, "ที่อยู่ลูกค้า"],
    [property?.deed_no, "เลขโฉนด"], [property?.land_area, "เนื้อที่ดินของแปลง"], [property?.house_no, "บ้านเลขที่ของแปลง"], [location.province, "ที่ตั้งโครงการ"],
    [property?.land_price_per_wah_cents, "ราคาที่ดินเพิ่ม-ลดต่อตารางวา"], [issuer.signer_name, "ผู้มีอำนาจลงนามของบริษัท"],
  ].filter(([value]) => value == null || value === "").map(([, label]) => label as string);
  return <>
    {missing.length > 0 && <p className={styles.missing} role="status">ข้อมูลที่ยังไม่มีในระบบ จะพิมพ์เป็นเส้นให้เขียนเอง: {missing.join(" · ")}</p>}
    <article className={`${styles.paper} ${styles.contract}`}>
      <h1 className={styles.title}>สัญญาจอง</h1>
      <p className={styles.meta}>ทำที่ {booking.development}<br />วันที่ {formatDate(documentDate)}<br />เลขที่ {number ?? "ยังไม่ออกเลข"}</p>
      <p className={styles.indent}>สัญญาฉบับนี้ทำขึ้นระหว่าง <strong>{issuer.legal_name}</strong>
        {issuer.tax_id && <> เลขประจำตัวผู้เสียภาษี {issuer.tax_id}</>} โดย <Fill value={issuer.signer_name} wide /> ผู้มีอำนาจลงนาม
        สำนักงานตั้งอยู่ {issuer.address} ซึ่งต่อไปในสัญญานี้เรียกว่า “ผู้รับจอง” ฝ่ายหนึ่ง</p>
      <p className={styles.indent}>กับ <strong>{customer.full_name}</strong> ถือบัตรเลขที่ <Fill value={customer.id_card_no} wide /> อายุ <Fill value={age} /> ปี
        {hasParts || !customer.address ? <> อยู่บ้านเลขที่ <Fill value={parts?.house_no} /> หมู่ที่ <Fill value={parts?.moo} /> ซอย <Fill value={parts?.soi} />
          {" "}ถนน <Fill value={parts?.road} /> ตำบล/แขวง <Fill value={parts?.subdistrict} /> อำเภอ/เขต <Fill value={parts?.district} /> จังหวัด <Fill value={parts?.province} /></>
          : <> อยู่ที่ {customer.address}</>}
        {" "}โทรศัพท์ <Fill value={customer.phone} /> ซึ่งต่อไปในสัญญานี้เรียกว่า “ผู้จอง” อีกฝ่ายหนึ่ง</p>
      <p className={styles.indent}>ทั้งสองฝ่ายตกลงทำสัญญาจอง ซึ่งต่อไปในสัญญานี้เรียกว่า “ทรัพย์สิน” ดังนี้</p>
      <p><strong>ข้อ 1.</strong> ที่ดินโฉนดเลขที่ <Fill value={property?.deed_no} /> เนื้อที่ <Fill value={property?.land_area} /> ตร.ว.
        พร้อมสิ่งปลูกสร้าง{model && <> แบบ {model}</>} โครงการ {booking.development} แปลงที่ {booking.plot}
        {" "}ตั้งอยู่เลขที่ <Fill value={property?.house_no} /> หมู่ที่ <Fill value={property?.moo} /> ซอย <Fill value={location.soi} /> ถนน <Fill value={location.road} />
        {" "}ตำบล/แขวง <Fill value={location.subdistrict} /> อำเภอ/เขต <Fill value={location.district} /> จังหวัด <Fill value={location.province} /> จำนวน 1 หลัง</p>
      <p><strong>ข้อ 2.</strong> ราคาทรัพย์สินตามข้อ 1. เป็นจำนวนเงินทั้งสิ้น <Amount cents={booking.total_cents} />
        {" "}ที่ดินเพิ่ม-ลดตารางวาละ <Fill value={baht(property?.land_price_per_wah_cents)} /> บาท</p>
      <p><strong>ข้อ 3.</strong> การชำระเงินดังกล่าวตามข้อ 1. และข้อ 2. นั้น ผู้จองตกลงชำระให้แก่ผู้รับจอง ดังนี้</p>
      <p className={styles.indent}>3.1 ผู้จองตกลงชำระเงินดาวน์รวมทั้งสิ้น <Amount cents={booking.down_cents} /></p>
      <p className={styles.indent}>3.2 ซึ่งผู้จองได้ชำระเงินให้แก่ผู้รับจองแล้วในวันจองเป็นเงิน <Amount cents={booking.booking_cents} /></p>
      <p className={styles.indent}>3.3 ผู้รับจองมีความประสงค์จะขายที่ดินพร้อมสิ่งปลูกสร้างแปลงดังกล่าวในสัญญาข้อ 1. ให้กับผู้จอง โดยคู่สัญญาทั้งสองฝ่าย
        ตกลงจะทำสัญญาจะซื้อจะขายที่ดินพร้อมสิ่งปลูกสร้างและชำระเงินในการทำสัญญาดังกล่าว เป็นจำนวนเงิน <Amount cents={booking.contract_cents} />
        {" "}ภายในวันที่ <Fill value={booking.contract_date ? formatDate(booking.contract_date) : null} /></p>
      <p className={styles.indent}>3.4 และเมื่อได้ทำสัญญาจะซื้อจะขายกันแล้ว ผู้จองและผู้รับจองตกลงให้ถือเอาเงินค่าจองที่ผู้จองได้ชำระตามข้อ 3.2
        เป็นส่วนหนึ่งของราคาทรัพย์สินตามข้อ 2</p>
      <p><strong>ข้อ 4.</strong> หาก “ผู้จอง” ผิดสัญญาไม่มาดำเนินการหรือไม่สามารถทำสัญญาจะซื้อจะขายทรัพย์สินตามข้อ 1. กับ “ผู้รับจอง”
        ตามกำหนดเวลาในข้อ 3.3 ถือว่า “ผู้จอง” สละสิทธิ์ในการซื้อทรัพย์สินแปลงดังกล่าวในข้อ 1. และยินยอมให้ “ผู้รับจอง” ริบเงินที่ได้ชำระไว้แล้วทั้งสิ้น</p>
      <p className={`${styles.indent} ${styles.closing}`}>สัญญานี้ทำขึ้นเป็น 2 ฉบับ มีข้อความถูกต้องตรงกัน คู่สัญญาทั้งสองฝ่ายได้อ่านและเข้าใจข้อความในสัญญาฉบับนี้โดยตลอดแล้ว
        เห็นว่าถูกต้องตรงตามความประสงค์ จึงได้ลงลายมือชื่อไว้เป็นหลักฐานต่อหน้าพยาน และเก็บสัญญาไว้ฝ่ายละหนึ่งฉบับ</p>
      <div className={styles.signGrid}>
        {[["ผู้จอง", customer.full_name], ["ผู้รับจอง", issuer.signer_name], ["พยาน", ""], ["พยาน", ""]].map(([role, name], index) => <div key={index}>
          <p>ลงชื่อ ........................................ {role}</p><p>( {name || <span className={styles.blank} />} )</p>
        </div>)}
      </div>
    </article>
  </>;
}
