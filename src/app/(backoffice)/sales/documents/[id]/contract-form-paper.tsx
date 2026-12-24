import type { ReactNode } from "react";
import { z } from "zod";
import { firstClauseNumber, missedCountGap, splitClauses } from "@/lib/sales/contract-clauses";
import { annexText, dashedId, hasBuyerAddress, splitItems, type PaperField, type PaperValues } from "@/lib/sales/contract-form";
import { addMonths, ageOn, formatDate, formatLongDate } from "@/lib/sales/date";
import { formatMoney } from "@/lib/sales/money";
import type { SummaryPayload } from "./booking-summary-paper";
import { contractMoneyText } from "./contract-money-text";
import { addCents, type Property } from "./contract-parts";
import type { DownInstalments } from "./sale-contract-paper";
import styles from "./booking-summary-paper.module.css";

/** Where a value that is not typed on the paper is kept: each one is a form that opens over the contract (ADR 0093). */
export type PaperSource = "sale" | "unit" | "summary" | "project" | "company" | "text";
export const sellerSchema = z.object({ legal_name: z.string(), address: z.string(), signer_name: z.string(), contact: z.string().default(""),
  address_parts: z.record(z.string(), z.string()).default({}) });
export type PaperFacts = {
  summary: SummaryPayload; property: Property | null | undefined; seller: z.infer<typeof sellerSchema>; contractText: string;
  /** The buyer's one-line address; it prints while the split one is empty. */
  buyerAddress: string; instalments: DownInstalments | null;
};
/** Turns the paper into a form: `field` is a place to type, `repeat` shows it again further down, `link` is a value kept elsewhere. */
export type PaperControls = {
  field: (key: PaperField, shown: ReactNode) => ReactNode; repeat: (key: PaperField, shown: ReactNode) => ReactNode;
  link: (source: PaperSource, name: string, shown: ReactNode, item?: number) => ReactNode;
};
const printed: PaperControls = { field: (_key, shown) => shown, repeat: (_key, shown) => shown, link: (_source, _name, shown) => shown };

/** A missing value prints as a dotted line to fill in by hand. */
const Value = ({ children }: { children?: string | null }) => children?.trim() ? <b className={styles.value}>{children}</b> : <span className={styles.blank} />;
const baht = (cents: string | null | undefined) => cents && cents !== "0" ? formatMoney(cents).replace(/\.00$/, "") : "-";
const Money = ({ cents }: { cents: string | null | undefined }) =>
  <><Value>{baht(cents)}</Value> บาท (<Value>{baht(cents) === "-" ? "-" : contractMoneyText(cents ?? "0")}</Value>)</>;
const detail = (summary: SummaryPayload, key: string) => { const value = summary.details[key]; return typeof value === "string" || typeof value === "number" ? String(value) : ""; };
/** The contact line is often typed with its own label. */
const phoneOf = (contact: string) => contact.replace(/^\s*(?:โทรศัพท์|โทร)\s*\.?\s*/, "").trim();

/** The company's 3-sheet sale contract and its attached agreements, filled in by the same values on screen and on paper. */
export function ContractFormPaper({ facts, values, controls = printed }: { facts: PaperFacts; values: PaperValues; controls?: PaperControls }) {
  const { summary, property, seller, instalments } = facts;
  const { field, link, repeat } = controls;
  const isForm = controls !== printed;
  const shown = (key: PaperField) => <Value>{key === "contract_date" ? values[key] && formatLongDate(values[key]) : key === "id_card_no" ? dashedId(values[key]) : values[key]}</Value>;
  const place = (key: PaperField) => field(key, shown(key));
  const again = (key: PaperField) => repeat(key, shown(key));
  const project = (name: string, value?: string) => link("project", name, <Value>{value}</Value>);
  const company = (name: string, value?: string) => link("company", name, <Value>{value}</Value>);
  const agreed = (name: string, cents: string | null | undefined) => link("summary", name, <Money cents={cents} />);
  const location = property?.location ?? {}, sellerAt = seller.address_parts;
  const age = ageOn(values.birth_date, values.contract_date);
  const conditions = splitItems(summary.conditions), freebies = splitItems(summary.freebies);
  const clauses = splitClauses(facts.contractText), gap = missedCountGap(clauses);
  const clause = (text: string, index: number) => <p key={index} className={styles.indent} data-open={gap?.index === index || undefined}>
    {link("text", "clause", <span className={styles.clauseNumber}>ข้อ {firstClauseNumber + index}.</span>, index)}
    {" "}{gap?.index === index ? <>{gap.before}{place("missed_count")}{gap.after}</> : text}</p>;
  const sellerName = <>{company("legal_name", seller.legal_name)} โดย {company("signer_name", seller.signer_name)}</>;
  const instalment = (number: number) => {
    const isDue = instalments && number <= instalments.count;
    return <p key={number} className={styles.indent}>งวดที่ {number} ชำระภายในวันที่ {link("summary", "down_date",
      <Value>{!isDue ? "-" : summary.down_date ? formatDate(addMonths(summary.down_date, number - 1)) : ""}</Value>)}
      {" "}จำนวนเงิน {agreed("down", isDue ? number === instalments.count ? instalments.last : instalments.each : null)}</p>;
  };
  const hasMore = !!instalments && instalments.count > 4;
  const agreements = [{ topic: "เงื่อนไข", name: "conditions", lead: "ทั้งสองฝ่ายตกลงเงื่อนไขเพิ่มเติม ดังนี้", items: conditions },
    { topic: "ของแถม", name: "freebies", lead: "ผู้จะขายตกลงให้ของแถมแก่ผู้จะซื้อ ดังนี้", items: freebies }].filter(item => item.items.length > 0);
  return <>
    <article className={`${styles.paper} ${styles.contract} ${styles.sheet}`} data-form={isForm || undefined}>
      <h2 className={styles.title}>สัญญาจะซื้อจะขายที่ดินพร้อมสิ่งปลูกสร้าง</h2>
      <p className={styles.meta} data-open>ทำที่ {place("place")}<br />วันที่ {place("contract_date")}</p>
      <p className={styles.indent} data-open>สัญญาฉบับนี้ทำขึ้นระหว่าง {sellerName} ถือบัตร {place("seller_card_kind")} เลขที่ {place("seller_card_no")} อายุ {place("seller_age")} ปี
        {Object.values(sellerAt).some(Boolean) ? <> อยู่บ้านเลขที่ {company("address_house_no", sellerAt.house_no)} หมู่ที่ {company("address_moo", sellerAt.moo)}
          {" "}ซอย {company("address_soi", sellerAt.soi)} ถนน {company("address_road", sellerAt.road)} ตำบล/แขวง {company("address_subdistrict", sellerAt.subdistrict)}
          {" "}อำเภอ/เขต {company("address_district", sellerAt.district)} จังหวัด {company("address_province", sellerAt.province)}</>
          : <> อยู่ที่ {company("address_house_no", seller.address)}</>}
        {" "}โทรศัพท์ {company("contact", phoneOf(seller.contact))} ซึ่งต่อไปในสัญญานี้เรียกว่า “<strong>ผู้จะขาย</strong>” ฝ่ายหนึ่ง</p>
      <p className={styles.indent} data-open>กับ {place("full_name")} ถือบัตรประชาชน เลขที่ {place("id_card_no")}
        {isForm && <> <small className={styles.screenNote}>วันเกิด</small> {place("birth_date")}</>} อายุ {repeat("birth_date", <Value>{age === null ? "" : String(age)}</Value>)} ปี
        {!isForm && facts.buyerAddress.trim() && !hasBuyerAddress(values) ? <> อยู่ที่ <Value>{facts.buyerAddress}</Value></>
          : <> อยู่บ้านเลขที่ {place("address_house_no")} หมู่ที่ {place("address_moo")} ตรอก/ซอย {place("address_soi")} ถนน {place("address_road")}
            {" "}ตำบล/แขวง {place("address_subdistrict")} อำเภอ/เขต {place("address_district")} จังหวัด {place("address_province")}</>}
        {isForm && facts.buyerAddress.trim() && !hasBuyerAddress(values) && <> <small className={styles.screenNote}>(ถ้าไม่กรอกที่อยู่ จะพิมพ์ “อยู่ที่ {facts.buyerAddress}”)</small></>}
        {" "}โทรศัพท์ {place("phone")} ซึ่งต่อไปในสัญญานี้เรียกว่า “<strong>ผู้จะซื้อ</strong>” อีกฝ่ายหนึ่ง
        ทั้งสองฝ่ายตกลงทำสัญญาจะซื้อจะขาย {place("object")} ซึ่งต่อไปในสัญญานี้เรียกว่า “ทรัพย์สิน” คือ</p>
      <p className={styles.indent} data-open>ข้อ 1. ที่ดินโฉนดเลขที่ {place("deed_no")} เนื้อที่ {place("land_area")} ตร.ว. พร้อม {link("sale", "model", <Value>{detail(summary, "model")}</Value>)}
        {" "}พื้นที่ใช้สอย {link("sale", "usable_area", <Value>{detail(summary, "usable_area") || String(summary.house?.usable_area_m2 ?? "")}</Value>)} ตร.ม.
        โครงการ {project("name", summary.development)} แปลงที่ {link("unit", "unit", <Value>{summary.plot}</Value>)} ตั้งอยู่เลขที่ {place("house_no")} หมู่ที่ {place("moo")}
        {" "}ซอย {project("location_soi", location.soi)} ถนน {project("location_road", location.road)} ตำบล/แขวง {project("location_subdistrict", location.subdistrict)}
        {" "}อำเภอ/เขต {project("location_district", location.district)} จังหวัด {project("location_province", location.province)} จำนวน {place("house_count")} หลัง</p>
      <p className={styles.indent}>ข้อ 2. ราคาทรัพย์สินตามข้อ 1 เป็นจำนวนเงินทั้งสิ้น {link("sale", summary.promotion_cents ? "promotion_price" : "list_price", <Money cents={summary.total_cents} />)}
        {" "}เนื้อที่เพิ่ม-ลดตารางวาละ {project("land_price_per_wah", property?.land_price_per_wah_cents ? baht(property.land_price_per_wah_cents) : "")} บาท</p>
      <p className={styles.indent}>ข้อ 3. การชำระเงินค่าทรัพย์สินดังกล่าวตาม ข้อ 1. และข้อ 2. นั้น ผู้จะซื้อตกลงชำระให้แก่ผู้จะขาย ดังนี้:</p>
      <p className={styles.indent}>3.1 ผู้จะซื้อตกลงชำระเงินดาวน์รวมทั้งสิ้น {agreed("down", addCents(summary.booking_cents, summary.contract_cents, summary.down_cents))}</p>
      <p className={styles.indent}>3.2 ซึ่งผู้จะซื้อได้ชำระเงินให้แก่ผู้จะขายแล้วในวันจองเป็นเงิน {agreed("booking", summary.booking_cents)}</p>
      <p className={styles.indent}>3.3 ในวันทำสัญญานี้ผู้จะซื้อได้ชำระเงินให้แก่ผู้จะขายอีกเป็นจำนวนเงิน {agreed("contract", summary.contract_cents)}</p>
      <p className={styles.indent}>3.4 รวมเป็นเงินที่ได้ชำระแล้ว {agreed("contract", addCents(summary.booking_cents, summary.contract_cents))}</p>
      <p className={styles.indent}>3.5 เงินดาวน์ส่วนที่เหลือค้างชำระอีกจำนวน {agreed("down", summary.down_cents)} ผู้จะซื้อตกลงผ่อนชำระอีก {link("summary", "down_count",
        <Value>{instalments ? String(instalments.count) : baht(summary.down_cents) === "-" ? "-" : ""}</Value>)} งวด
        โดยชำระทุกวันที่ {link("summary", "down_date", <Value>{!instalments ? "-" : summary.down_date ? String(Number(summary.down_date.slice(8, 10))) : ""}</Value>)} ของเดือน</p>
      {[1, 2, 3, 4].map(instalment)}
      <p className={styles.indent}>งวดถัดไปชำระเป็นเงินงวดละ {agreed("down", hasMore ? instalments.each : null)} จนครบงวดตามสัญญา
        {hasMore && instalments.last !== instalments.each && <> (งวดสุดท้าย {link("summary", "down", <Value>{baht(instalments.last)}</Value>)} บาท)</>}</p>
      <p className={styles.indent}>3.6 ชำระเงินส่วนที่เหลือจากการชำระเงินดาวน์เป็นจำนวน {agreed("down", summary.balance_cents)} ชำระในวันที่โอนกรรมสิทธิ์ที่ดิน</p>
      <p className={styles.indent}>3.7 {link("summary", conditions.length || !freebies.length ? "conditions" : "freebies", <Value>{annexText(conditions.length, freebies.length)}</Value>)}</p>
    </article>
    {clauses.length > 1 && <article className={`${styles.paper} ${styles.contract} ${styles.sheet}`} data-form={isForm || undefined}>{clauses.slice(0, -1).map(clause)}</article>}
    <article className={`${styles.paper} ${styles.contract} ${styles.sheet}`} data-form={isForm || undefined}>
      {clauses.length > 0 ? clause(clauses[clauses.length - 1], clauses.length - 1) : isForm && <p className={styles.indent}>{link("text", "clause", <>ข้อ 4–13 <Value /></>)}</p>}
      <p className={styles.indent}>สัญญานี้ทำขึ้นเป็น 2 ฉบับ มีข้อความถูกต้องตรงกัน คู่สัญญาทั้งสองฝ่ายได้อ่านและเข้าใจข้อความในสัญญาฉบับนี้โดยตลอดแล้วเห็นว่าถูกต้องตรงตามความประสงค์
        จึงได้ลงลายมือชื่อไว้เป็นหลักฐานต่อหน้าพยานและเก็บสัญญาไว้ฝ่ายละหนึ่งฉบับ</p>
      <Signatures rows={[["ผู้จะซื้อ", again("full_name")], ["ผู้จะขาย", sellerName], ["พยาน", place("witness_1")], ["พยาน", place("witness_2")], ["ผู้พิมพ์", place("typist")]]} />
    </article>
    {agreements.map(({ topic, name, lead, items }, index) => <article key={name} className={`${styles.paper} ${styles.contract} ${styles.sheet}`} data-form={isForm || undefined}>
      {isForm && <p className={`${styles.screenNote} ${styles.sheetNote}`}>เอกสารแยกจากข้อ 3.7: บันทึกแนบท้ายฉบับที่ {index + 1} (ข้อความเป็นร่าง)</p>}
      <h2 className={styles.title}>บันทึกข้อตกลงแนบท้ายสัญญาจะซื้อจะขาย ฉบับที่ {index + 1}</h2>
      <p className={styles.topic}>เรื่อง {topic}</p>
      <p className={styles.meta}>ทำที่ {again("place")}<br />วันที่ {again("contract_date")}</p>
      <p className={styles.indent}>บันทึกฉบับนี้ทำขึ้นระหว่าง {company("legal_name", seller.legal_name)} “ผู้จะขาย” กับ {again("full_name")} “ผู้จะซื้อ” โดยถือเป็นส่วนหนึ่งของสัญญาจะซื้อจะขาย
        โครงการ {project("name", summary.development)} แปลงที่ {link("unit", "unit", <Value>{summary.plot}</Value>)} ฉบับลงวันที่ {again("contract_date")}</p>
      <p className={styles.indent}>{lead}</p>
      <ol className={styles.agreed}>{items.map((item, position) => <li key={position}>{link("summary", name, <Value>{item}</Value>, position)}</li>)}</ol>
      <p className={styles.indent}>บันทึกนี้ทำขึ้นเป็น 2 ฉบับ มีข้อความถูกต้องตรงกัน คู่สัญญาได้อ่านและเข้าใจโดยตลอดแล้ว จึงลงลายมือชื่อไว้เป็นหลักฐาน และเก็บไว้ฝ่ายละหนึ่งฉบับ</p>
      <Signatures rows={[["ผู้จะซื้อ", again("full_name")], ["ผู้จะขาย", sellerName], ["พยาน", again("witness_1")], ["พยาน", again("witness_2")]]} />
    </article>)}
  </>;
}

function Signatures({ rows }: { rows: [role: string, name: ReactNode][] }) {
  return <div className={styles.signGrid}>{rows.map(([role, name], index) => <div key={index} data-last={index === 4 || undefined}>
    <p>ลงชื่อ ............................... {role}</p><p>( {name} )</p>
  </div>)}</div>;
}
