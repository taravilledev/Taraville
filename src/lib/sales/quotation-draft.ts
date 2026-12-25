import type { z } from "zod";
import type { AgreementDetail } from "./agreement-models";
import { quotationPaperSchema, type quotationInputSchema } from "./agreement-inputs";
import { todayInBangkok } from "./date";
import type { CustomerSnapshot, SalesCase } from "./models";
import { formatMoney, parseMoney } from "./money";
import { latestOf } from "./paper-customer";

export const houseFields = [
  { key: "model", label: "แบบบ้าน" }, { key: "stories", label: "จำนวนชั้น" },
  { key: "bedrooms", label: "ห้องนอน" }, { key: "kitchens", label: "ห้องครัว" },
  { key: "bathrooms", label: "ห้องน้ำ" }, { key: "usable_area", label: "พื้นที่ใช้สอย (ตร.ม.)" },
] as const;
export type HouseKey = (typeof houseFields)[number]["key"];
export type QuotationPaper = z.infer<typeof quotationPaperSchema>;
export type SpecRow = { item: string; detail: string; note: string };
/** A quotation as it stands on the paper: numbers and money stay as typed until it is saved. */
export type QuotationDraft = {
  house: Record<HouseKey, string>; price: string; isUnpriced: boolean; specs: SpecRow[]; exclusions: string[]; description: string; paper: QuotationPaper;
};
type Saved = AgreementDetail["documents"][number]["payload"];
const materialItems = ["ระบบกำจัดปลวก", "โครงสร้างฐานราก", "พื้นรอบบ้าน", "วัสดุมุงหลังคา",
  "ระดับความสูงของตัวบ้าน", "ผนัง", "พื้น", "วัสดุต่างๆ", "งานฝ้า", "สีภายนอก", "สีภายใน", "งานไฟ หน้ากากปลั๊ก สวิตช์",
  "ตู้ Load", "ระบบน้ำภายนอก", "งานประตู-หน้าต่าง-อลูมิเนียม", "งานประตูภายนอก และภายใน", "งานอลูมิเนียม", "ราวระเบียงกันตก"];

/** A new edition starts from `saved`; the first one from what the project already knows. A price that included the design fee is not carried over. `then` is the customer's record as `saved` was made. */
export function startQuotation(sale: SalesCase, saved?: Saved, designArea?: string | null, then?: CustomerSnapshot): QuotationDraft {
  const brief: Partial<Record<string, string>> = sale.house_brief ?? {}, paper = saved?.paper, customer = sale.customer_snapshot;
  const house = (key: HouseKey) => {
    const kept = saved?.house?.[key] ?? saved?.details?.[key];
    if (typeof kept === "string" || typeof kept === "number") return String(kept);
    return (key === "usable_area" && designArea && String(Number(designArea))) || brief[key] || (key === "stories" ? "1" : ["bedrooms", "kitchens", "bathrooms"].includes(key) ? "0" : "");
  };
  const hasPrice = !!saved?.total_cents && saved.total_cents !== "0" && saved.price_set !== false;
  return {
    house: Object.fromEntries(houseFields.map(({ key }) => [key, house(key)])) as QuotationDraft["house"],
    price: hasPrice && saved.design_fee_separate ? formatMoney(saved.total_cents!).replaceAll(",", "") : "", isUnpriced: !!saved && !hasPrice,
    specs: saved?.spec_rows ?? materialItems.map(item => ({ item, detail: "", note: "" })), exclusions: saved?.exclusions ?? [], description: saved?.description === saved?.house?.model ? "" : saved?.description ?? "",
    paper: {
      schema_version: 1, customer_name: latestOf(paper?.customer_name, customer?.full_name, then?.full_name) ?? customer?.full_name ?? sale.customer_name,
      customer_phone: latestOf(paper?.customer_phone, customer?.phone, then?.phone) ?? customer?.phone ?? "",
      customer_address: latestOf(paper?.customer_address, customer?.address, then?.address) ?? customer?.address ?? "", site_address: paper?.site_address ?? String(sale.details?.site_address ?? ""),
      salesperson: paper?.salesperson ?? (customer?.salesperson || sale.responsible_name), manager: paper?.manager ?? "", work_type: paper?.work_type ?? "",
      document_date: todayInBangkok(), footnote: paper?.footnote ?? "",
    },
  };
}

function priceCents({ price, isUnpriced }: QuotationDraft) {
  if (isUnpriced) return null;
  try { return parseMoney(price.replaceAll(",", "")); } catch { return null; }
}
export function quotationInput(draft: QuotationDraft): z.input<typeof quotationInputSchema> {
  const { house, specs, exclusions, description, paper } = draft;
  return { house, total_cents: priceCents(draft), spec_rows: specs, exclusions, description, paper };
}

export type Problem = { id: string; label: string; why: string };
/** What still stops a quotation, in the order of its pages. `id` is the place on the paper. */
export function quotationProblems(draft: QuotationDraft): Problem[] {
  const { house, paper, specs, exclusions } = draft, problems: Problem[] = [], cents = priceCents(draft);
  const stop = (isWrong: boolean, id: string, label: string, why: string) => { if (isWrong) problems.push({ id: `quote-${id}`, label, why }); };
  stop(!quotationPaperSchema.shape.document_date.safeParse(paper.document_date).success, "document_date", "วันที่ใบเสนอราคา", "เลือกวันที่ใบเสนอราคา");
  stop(!paper.customer_name.trim(), "customer_name", "ชื่อลูกค้า", "ใส่ชื่อลูกค้า");
  for (const { key, label } of houseFields) {
    const value = house[key];
    if (key === "model") stop(!value.trim(), key, label, "ใส่แบบบ้าน");
    else if (key === "usable_area") stop(!/^\d{1,9}(?:\.\d{1,3})?$/.test(value) || Number(value) <= 0, key, "พื้นที่ใช้สอย", "ใส่พื้นที่ใช้สอยมากกว่า 0 และทศนิยมไม่เกิน 3 ตำแหน่ง");
    else stop(!/^\d{1,3}$/.test(value) || (key === "stories" && Number(value) < 1), key, label, `ใส่${label}เป็นจำนวนเต็มตั้งแต่ ${key === "stories" ? 1 : 0} ขึ้นไป`);
  }
  stop(!draft.isUnpriced && (!cents || cents === "0"), "price", "ราคาก่อสร้าง", "ใส่ราคามากกว่า 0 และทศนิยมไม่เกิน 2 ตำแหน่ง หรือติ๊กว่ายังไม่ระบุราคา");
  specs.forEach((row, at) => stop(!row.item.trim(), `item-${at}`, `ชื่อรายการที่ ${at + 1}`, "ใส่ชื่อรายการ หรือลบแถวที่ไม่ใช้"));
  exclusions.forEach((text, at) => stop(!text.trim(), `exclusion-${at}`, `เงื่อนไขข้อที่ ${at + 1}`, "ใส่ข้อความเงื่อนไข หรือลบข้อที่ไม่ใช้"));
  return problems;
}
