import { z } from "zod";
import { formatMoney } from "@/lib/sales/money";
import { ageOn } from "@/lib/sales/date";
import type { addressPartKeys, customerSnapshotSchema, locationKeys } from "@/lib/sales/models";
import { contractMoneyText } from "./contract-money-text";
import { asPrinted, type PanelSource, type PaperWord } from "./paper-word";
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

type ContractFacts = { customer: CustomerSnapshot; issuer: ContractIssuer; property: Property | null | undefined; documentDate: string };
/** Facts the system lacks, each under the word on the paper that keeps it. */
export function contractGaps({ customer, issuer, property, documentDate }: ContractFacts) {
  const places: [value: unknown, label: string, source: PanelSource, name: string][] = [
    [customer.id_card_no, "เลขบัตรประชาชนลูกค้า", "customer", "id_card_no"], [ageOn(customer.birth_date, documentDate), "วันเกิดลูกค้า", "customer", "birth_date"],
    [hasAddress(customer) || customer.address, "ที่อยู่ลูกค้า", "customer", "address_house_no"], [property?.deed_no, "เลขโฉนด", "plot", "deed_no"],
    [property?.land_area, "เนื้อที่ดินของแปลง", "plot", "land_area"], [property?.house_no, "บ้านเลขที่ของแปลง", "plot", "house_no"],
    [property?.location.province, "ที่ตั้งโครงการ", "project", "location_province"], [property?.land_price_per_wah_cents, "ราคาที่ดินเพิ่ม-ลดต่อตารางวา", "project", "land_price_per_wah"],
    [issuer.signer_name, "ผู้มีอำนาจลงนามของบริษัท", "company", "signer_name"]];
  return places.filter(([value]) => value == null || value === "" || value === false).map(([, label, source, name]) => ({ id: `${source}.${name}`, label }));
}

/** Screen-only list of facts the system lacks; they print as dotted lines. */
export function MissingNotice(facts: ContractFacts) {
  const missing = contractGaps(facts);
  return missing.length > 0 ? <p className={styles.missing} role="status">ข้อมูลที่ยังไม่มีในระบบ จะพิมพ์เป็นเส้นให้เขียนเอง: {missing.map(({ label }) => label).join(" · ")}</p> : null;
}

export function SellerParty({ issuer, role, word = asPrinted }: { issuer: ContractIssuer; role: string; word?: PaperWord }) {
  return <p className={styles.indent}>สัญญาฉบับนี้ทำขึ้นระหว่าง {word("company", "legal_name", <strong>{issuer.legal_name}</strong>)}
    {issuer.tax_id && <> เลขประจำตัวผู้เสียภาษี {word("company", "tax_id", issuer.tax_id)}</>} โดย {word("company", "signer_name", <Fill value={issuer.signer_name} wide />)} ผู้มีอำนาจลงนาม
    สำนักงานตั้งอยู่ {word("company", "address", issuer.address)} ซึ่งต่อไปในสัญญานี้เรียกว่า “{role}” ฝ่ายหนึ่ง</p>;
}

export function BuyerParty({ customer, documentDate, role, word = asPrinted }: { customer: CustomerSnapshot; documentDate: string; role: string; word?: PaperWord }) {
  const part = (key: (typeof addressPartKeys)[number]) => word("customer", `address_${key}`, <Fill value={customer.address_parts?.[key]} />);
  return <p className={styles.indent}>กับ {word("customer", "full_name", <strong>{customer.full_name}</strong>)} ถือบัตรประจำตัวประชาชนเลขที่ {word("customer", "id_card_no", <Fill value={customer.id_card_no} wide />)}
    {" "}อายุ {word("customer", "birth_date", <Fill value={ageOn(customer.birth_date, documentDate)} />)} ปี
    {hasAddress(customer) || !customer.address ? <> อยู่บ้านเลขที่ {part("house_no")} หมู่ที่ {part("moo")} ซอย {part("soi")}
      {" "}ถนน {part("road")} ตำบล/แขวง {part("subdistrict")} อำเภอ/เขต {part("district")} จังหวัด {part("province")}</>
      : <> อยู่ที่ {word("customer", "address", customer.address)}</>}
    {" "}โทรศัพท์ {word("customer", "phone", <Fill value={customer.phone} />)} ซึ่งต่อไปในสัญญานี้เรียกว่า “{role}” อีกฝ่ายหนึ่ง</p>;
}

/** Clause 1: the deed, the house and where the plot is. Usable area prints only on the sale contract. */
export function PropertyClause({ property, development, plot, model, usableArea, word = asPrinted }: {
  property: Property | null | undefined; development: string; plot: string; model: string; usableArea?: string | null; word?: PaperWord;
}) {
  const ofPlot = (key: "deed_no" | "land_area" | "house_no" | "moo") => word("plot", key, <Fill value={property?.[key]} />);
  const ofProject = (key: (typeof locationKeys)[number]) => word("project", `location_${key}`, <Fill value={property?.location[key]} />);
  return <p><strong>ข้อ 1.</strong> ที่ดินโฉนดเลขที่ {ofPlot("deed_no")} เนื้อที่ {ofPlot("land_area")} ตร.ว.
    พร้อมสิ่งปลูกสร้าง{model && <> บ้านแบบ {word("sale", "model", model)}</>}
    {usableArea !== undefined && <> พื้นที่ใช้สอย <Fill value={usableArea} /> ตร.ม.</>} โครงการ {word("project", "name", development)} แปลงที่ {word("unit", "unit", plot)}
    {" "}ตั้งอยู่เลขที่ {ofPlot("house_no")} หมู่ที่ {ofPlot("moo")} ซอย {ofProject("soi")} ถนน {ofProject("road")}
    {" "}ตำบล/แขวง {ofProject("subdistrict")} อำเภอ/เขต {ofProject("district")} จังหวัด {ofProject("province")} จำนวน 1 หลัง</p>;
}

export function SignLines({ rows }: { rows: [role: string, name: string][] }) {
  return <div className={styles.signGrid}>
    {rows.map(([role, name], index) => <div key={index}>
      <p>ลงชื่อ ........................................ {role}</p><p>( {name || <span className={styles.blank} />} )</p>
    </div>)}
  </div>;
}
