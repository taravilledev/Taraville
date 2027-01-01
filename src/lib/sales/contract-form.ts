import { z } from "zod";
import type { customerSnapshotSchema } from "./models";

// The Taraville sale contract as filled in on the paper (ADR 0093). Every blue place on it is one of these fields.
type Place = { label: string; size: number; isOptional?: true };
const field = (label: string, size: number, isOptional?: true): Place => ({ label, size, isOptional });
const buyerFields = {
  full_name: field("ชื่อผู้จะซื้อ", 14), id_card_no: field("เลขบัตรประชาชน", 17), birth_date: field("วันเกิด", 10),
  address_house_no: field("บ้านเลขที่ผู้จะซื้อ", 6), address_moo: field("หมู่ที่ผู้จะซื้อ", 3), address_soi: field("ซอยผู้จะซื้อ", 8), address_road: field("ถนนผู้จะซื้อ", 10),
  address_subdistrict: field("ตำบลผู้จะซื้อ", 10), address_district: field("อำเภอผู้จะซื้อ", 10), address_province: field("จังหวัดผู้จะซื้อ", 10), phone: field("โทรศัพท์", 11),
};
const plotFields = { deed_no: field("เลขโฉนด ระวาง เลขที่ดิน หน้าสำรวจ", 40), land_area: field("เนื้อที่ดิน", 5), house_no: field("บ้านเลขที่ของแปลง", 6), moo: field("หมู่ที่ของแปลง", 3) };
// Signed by hand on the day, so a blank name is normal and is not listed as missing.
const contractFields = {
  place: field("สถานที่ทำสัญญา", 18), contract_date: field("วันที่ทำสัญญา", 10), seller_card_kind: field("บัตรที่ผู้จะขายถือ", 3), seller_card_no: field("เลขที่บัตรผู้จะขาย", 3),
  seller_age: field("อายุผู้จะขาย", 3), object: field("สิ่งที่จะซื้อจะขาย", 18), house_count: field("จำนวนหลัง", 2), missed_count: field("ผิดนัดติดต่อกันกี่งวด", 2),
  witness_1: field("ชื่อพยานคนที่ 1", 18, true), witness_2: field("ชื่อพยานคนที่ 2", 18, true), typist: field("ชื่อผู้พิมพ์", 18, true),
};
export const paperFields = { ...buyerFields, ...plotFields, ...contractFields };
export type PaperField = keyof typeof paperFields;
export type PaperValues = Record<PaperField, string>;
export const paperFieldKeys = Object.keys(paperFields) as PaperField[];
export const plotFieldKeys = Object.keys(plotFields) as (keyof typeof plotFields)[];
export const isPlotField = (key: string) => key in plotFields;
const buyerAddressKeys = paperFieldKeys.filter(key => key.startsWith("address_"));

/** What `sales_cases.contract_form` and a signed contract's `payload.form` hold. */
export const contractFormSchema = z.record(z.string(), z.string());
type Facts = {
  customer: z.infer<typeof customerSnapshotSchema>; property: { deed_no: string; land_area: string; house_no: string; moo: string } | null | undefined;
  form: z.infer<typeof contractFormSchema> | null | undefined; development: string; today: string;
};
/** The paper's values from their three homes; a contract nobody has filled in yet starts from the company's usual wording. */
export function paperValues({ customer, property, form, development, today }: Facts): PaperValues {
  const usual: Partial<PaperValues> = { place: development, contract_date: today, seller_card_kind: "-", seller_card_no: "-", seller_age: "-",
    object: "ที่ดินพร้อมสิ่งปลูกสร้าง", house_count: "1", typist: customer.salesperson };
  const address = customer.address_parts as Record<string, string> | undefined;
  return Object.fromEntries(paperFieldKeys.map(key => [key,
    key in plotFields ? property?.[key as keyof typeof plotFields] ?? ""
      : key in contractFields ? (form ?? usual as Record<string, string>)[key] ?? ""
      : key.startsWith("address_") ? address?.[key.slice("address_".length)] ?? ""
      : customer[key as "full_name" | "phone" | "id_card_no" | "birth_date"] ?? ""])) as PaperValues;
}

const short = z.string().trim().max(200);
const isCount = (text: string) => /^[1-9]\d?$/.test(text);
/** The posted paper, split into the three homes `sales_save_property_contract_form` saves together. */
export const paperInputSchema = z.object({ ...Object.fromEntries(paperFieldKeys.map(key => [key, short])),
  full_name: short.min(1), phone: z.string().trim().max(80), id_card_no: z.string().transform(value => value.replace(/[\s-]/g, "")).pipe(z.string().regex(/^(\d{13})?$/)),
  birth_date: z.union([z.iso.date(), z.literal("")]), contract_date: z.iso.date(), missed_count: z.string().trim().refine(value => !value || isCount(value)), deed_no: z.string().trim().max(100), house_no: z.string().trim().max(100), moo: z.string().trim().max(100),
  land_area: z.string().trim().regex(/^(?:\d{1,9}(?:\.\d{1,3})?)?$/) }).transform(input => {
  const values = input as unknown as PaperValues;
  const pick = (fields: object) => Object.fromEntries(Object.keys(fields).map(key => [key, values[key as PaperField]]));
  return { plot: pick(plotFields), form: pick(contractFields), customer: { full_name: values.full_name, phone: values.phone, id_card_no: values.id_card_no,
    birth_date: values.birth_date, address_parts: Object.fromEntries(buyerAddressKeys.map(key => [key.slice("address_".length), values[key]])) } };
});

const digits = (value: string) => value.replace(/\D/g, "");
/** 1-2345-67890-12-3 while typing. */
export const dashedId = (value: string) => {
  const id = digits(value).slice(0, 13);
  return [id.slice(0, 1), id.slice(1, 5), id.slice(5, 10), id.slice(10, 12), id.slice(12)].filter(Boolean).join("-");
};
export const hasBuyerAddress = (values: PaperValues) => buyerAddressKeys.some(key => values[key].trim());
/** Blank places that would print as a line to fill in by hand. A one-line address prints instead of its blank parts,
 * and a contract text that states the count of missed instalments has no place for one. */
export const blankFields = (values: PaperValues, address: string, hasMissedCount: boolean) => paperFieldKeys.filter(key => !values[key].trim() && !paperFields[key].isOptional
  && (key !== "missed_count" || hasMissedCount)
  && !(key.startsWith("address_") && address.trim() && !hasBuyerAddress(values)));
const area = { soi: "ซอย", road: "ถนน", subdistrict: "ตำบล", district: "อำเภอ", province: "จังหวัด" };
type Kept = {
  seller: { signer_name: string; contact: string; address_parts: Record<string, string> };
  property: { location: Record<string, string>; land_price_per_wah_cents: string | null } | null | undefined; contractText: string;
  summary: { details: Record<string, unknown>; house?: { usable_area_m2: number | null } | null; down_cents?: string | null; down_count?: number | null; down_date?: string | null };
};
/** The usable area on every Taraville paper: what the sale agreed, and the house model's only while that is empty. */
export const usableAreaOf = ({ details, house }: Pick<Kept["summary"], "details" | "house">) => String(details.usable_area || house?.usable_area_m2 || "");
/** Blank places whose value is kept outside the contract, as `source.name` of the word to press. The company's one-line address prints while its split one is empty. */
export function keptBlanks({ seller, property, contractText, summary }: Kept): { id: string; label: string }[] {
  const { signer_name, contact, address_parts: address } = seller;
  const hasDown = !!summary.down_cents && summary.down_cents !== "0";
  const places: [id: string, label: string, value: unknown][] = [
    ["company.signer_name", "ผู้มีอำนาจลงนาม", signer_name],
    ...Object.entries(Object.values(address).some(Boolean) ? { house_no: "บ้านเลขที่", moo: "หมู่ที่", ...area } : {}).map(([key, label]): [string, string, unknown] => [`company.address_${key}`, `${label}ของบริษัท`, address[key]]),
    ["company.contact", "โทรศัพท์บริษัท", contact],
    ["sale.model", "แบบบ้าน", summary.details.model], ["sale.usable_area", "พื้นที่ใช้สอย", usableAreaOf(summary)],
    ...Object.entries(area).map(([key, label]): [string, string, unknown] => [`project.location_${key}`, `${label}ของโครงการ`, property?.location[key]]),
    ["project.land_price_per_wah", "ราคาที่ดินต่อตารางวา", property?.land_price_per_wah_cents],
    ["summary.down_count", "จำนวนงวดดาวน์", !hasDown || summary.down_count], ["summary.down_date", "วันนัดดาวน์งวดแรก", !hasDown || !summary.down_count || summary.down_date],
    ["text.clause", "ข้อความสัญญา ข้อ 4–13", contractText]];
  return places.filter(([, , value]) => !String(value ?? "").trim()).map(([id, label]) => ({ id, label }));
}
/** Why the paper cannot be printed yet; a blank place other than the name and the date only prints as a line. */
export function paperProblem(values: PaperValues, today: string): { error: string; field: PaperField } | null {
  const id = digits(values.id_card_no).length;
  if (!values.full_name.trim()) return { error: "ใส่ชื่อผู้จะซื้อก่อนพิมพ์", field: "full_name" };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(values.contract_date)) return { error: "ใส่วันที่ทำสัญญาก่อนพิมพ์", field: "contract_date" };
  if (id > 0 && id < 13) return { error: `เลขบัตรประชาชนยังขาดอีก ${13 - id} หลัก`, field: "id_card_no" };
  if (values.birth_date && (values.birth_date < "1900-01-01" || values.birth_date > today || values.birth_date > values.contract_date)) return { error: "วันเกิดไม่ถูกต้อง", field: "birth_date" };
  if (values.land_area.trim() && !/^\d{1,9}(\.\d{1,3})?$/.test(values.land_area.trim())) return { error: "เนื้อที่ดินต้องเป็นตัวเลข เช่น 50 หรือ 50.5", field: "land_area" };
  if (values.missed_count.trim() && !isCount(values.missed_count.trim())) return { error: "จำนวนงวดที่ผิดนัดต้องเป็นตัวเลข 1 ถึง 99", field: "missed_count" };
  return null;
}

/** Conditions and freebies are one text with one item per line; a typed dash is not part of the item. */
export const splitItems = (text: string) => text.split("\n").map(line => line.replace(/^\s*-\s*/, "").trim()).filter(Boolean);
/** Clause 3.7 names the agreements that follow the contract. */
export function annexText(conditions: number, freebies: number) {
  const names = [conditions > 0 && "เงื่อนไข", freebies > 0 && "ของแถม"].filter(Boolean);
  return names.length ? `${names.join("และ")}เป็นไปตามบันทึกข้อตกลงแนบท้ายสัญญา ${names.length} ฉบับ ซึ่งถือเป็นส่วนหนึ่งของสัญญานี้` : "-";
}
