import { z } from "zod";
import { formatMoney } from "@/lib/sales/money";
import { ageOn } from "@/lib/sales/date";
import type { customerSnapshotSchema } from "@/lib/sales/models";
import { contractMoneyText } from "./contract-money-text";
import styles from "./booking-summary-paper.module.css";

// Pieces shared by the printed Taraville reservation and sale contracts (ADR 0088, 0089).
export type CustomerSnapshot = z.infer<typeof customerSnapshotSchema>;
export type ContractIssuer = { legal_name: string; address: string; tax_id: string; signer_name: string };
// Plot and project facts copied when the paper was issued; older papers have none and print blanks.
export const propertySchema = z.object({ deed_no: z.string(), house_no: z.string(), moo: z.string(), land_area: z.string(),
  location: z.record(z.string(), z.string()), land_price_per_wah_cents: z.string().nullable() });
export type Property = z.infer<typeof propertySchema>;

/** A missing fact prints as a dotted line to fill in by hand (ADR 0088 decision 5). */
export function Fill({ value, wide }: { value?: string | number | null; wide?: boolean }) {
  return value != null && value !== "" ? <strong>{value}</strong> : <span className={wide ? `${styles.blank} ${styles.blankWide}` : styles.blank} />;
}
export const baht = (cents: string | null | undefined) => cents ? formatMoney(cents) : null;
export function Amount({ cents }: { cents: string | null | undefined }) {
  return <><Fill value={baht(cents)} /> บาท ({cents ? contractMoneyText(cents) : <span className={styles.blank} />})</>;
}
// Sums satang amounts; a missing amount counts as zero.
export const addCents = (...values: (string | null | undefined)[]) => values.reduce((sum, value) => sum + BigInt(value || "0"), BigInt(0)).toString();

const hasAddress = (customer: CustomerSnapshot) => !!customer.address_parts && Object.values(customer.address_parts).some(Boolean);

/** Screen-only list of facts the system lacks; they print as dotted lines. */
export function MissingNotice({ customer, issuer, property, documentDate }: {
  customer: CustomerSnapshot; issuer: ContractIssuer; property: Property | null | undefined; documentDate: string;
}) {
  const missing = [
    [customer.id_card_no, "เลขบัตรประชาชนลูกค้า"], [ageOn(customer.birth_date, documentDate), "วันเกิดลูกค้า"],
    [hasAddress(customer) || customer.address, "ที่อยู่ลูกค้า"], [property?.deed_no, "เลขโฉนด"], [property?.land_area, "เนื้อที่ดินของแปลง"],
    [property?.house_no, "บ้านเลขที่ของแปลง"], [property?.location.province, "ที่ตั้งโครงการ"],
    [property?.land_price_per_wah_cents, "ราคาที่ดินเพิ่ม-ลดต่อตารางวา"], [issuer.signer_name, "ผู้มีอำนาจลงนามของบริษัท"],
  ].filter(([value]) => value == null || value === "").map(([, label]) => label as string);
  return missing.length > 0 ? <p className={styles.missing} role="status">ข้อมูลที่ยังไม่มีในระบบ จะพิมพ์เป็นเส้นให้เขียนเอง: {missing.join(" · ")}</p> : null;
}

export function SellerParty({ issuer, role }: { issuer: ContractIssuer; role: string }) {
  return <p className={styles.indent}>สัญญาฉบับนี้ทำขึ้นระหว่าง <strong>{issuer.legal_name}</strong>
    {issuer.tax_id && <> เลขประจำตัวผู้เสียภาษี {issuer.tax_id}</>} โดย <Fill value={issuer.signer_name} wide /> ผู้มีอำนาจลงนาม
    สำนักงานตั้งอยู่ {issuer.address} ซึ่งต่อไปในสัญญานี้เรียกว่า “{role}” ฝ่ายหนึ่ง</p>;
}

export function BuyerParty({ customer, documentDate, role }: { customer: CustomerSnapshot; documentDate: string; role: string }) {
  const parts = customer.address_parts;
  return <p className={styles.indent}>กับ <strong>{customer.full_name}</strong> ถือบัตรประจำตัวประชาชนเลขที่ <Fill value={customer.id_card_no} wide />
    {" "}อายุ <Fill value={ageOn(customer.birth_date, documentDate)} /> ปี
    {hasAddress(customer) || !customer.address ? <> อยู่บ้านเลขที่ <Fill value={parts?.house_no} /> หมู่ที่ <Fill value={parts?.moo} /> ซอย <Fill value={parts?.soi} />
      {" "}ถนน <Fill value={parts?.road} /> ตำบล/แขวง <Fill value={parts?.subdistrict} /> อำเภอ/เขต <Fill value={parts?.district} /> จังหวัด <Fill value={parts?.province} /></>
      : <> อยู่ที่ {customer.address}</>}
    {" "}โทรศัพท์ <Fill value={customer.phone} /> ซึ่งต่อไปในสัญญานี้เรียกว่า “{role}” อีกฝ่ายหนึ่ง</p>;
}

/** Clause 1: the deed, the house and where the plot is. Usable area prints only on the sale contract. */
export function PropertyClause({ property, development, plot, model, usableArea }: {
  property: Property | null | undefined; development: string; plot: string; model: string; usableArea?: string | null;
}) {
  const location = property?.location ?? {};
  return <p><strong>ข้อ 1.</strong> ที่ดินโฉนดเลขที่ <Fill value={property?.deed_no} /> เนื้อที่ <Fill value={property?.land_area} /> ตร.ว.
    พร้อมสิ่งปลูกสร้าง{model && <> บ้านแบบ {model}</>}
    {usableArea !== undefined && <> พื้นที่ใช้สอย <Fill value={usableArea} /> ตร.ม.</>} โครงการ {development} แปลงที่ {plot}
    {" "}ตั้งอยู่เลขที่ <Fill value={property?.house_no} /> หมู่ที่ <Fill value={property?.moo} /> ซอย <Fill value={location.soi} /> ถนน <Fill value={location.road} />
    {" "}ตำบล/แขวง <Fill value={location.subdistrict} /> อำเภอ/เขต <Fill value={location.district} /> จังหวัด <Fill value={location.province} /> จำนวน 1 หลัง</p>;
}

export function SignLines({ rows }: { rows: [role: string, name: string][] }) {
  return <div className={styles.signGrid}>
    {rows.map(([role, name], index) => <div key={index}>
      <p>ลงชื่อ ........................................ {role}</p><p>( {name || <span className={styles.blank} />} )</p>
    </div>)}
  </div>;
}
