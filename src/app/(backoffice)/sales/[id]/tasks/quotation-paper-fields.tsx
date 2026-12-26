import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RemoveButton } from "@/components/ui/icon-button";
import type { HouseKey, QuotationDraft, SpecRow } from "@/lib/sales/quotation-draft";
import { cn } from "@/lib/utils";
import type { QuotationEdit, QuotationField } from "../../documents/[id]/quotation-edit";
import { fill, goToPlace, MoneyInput, PaperLink, PaperPlace, type PlaceField } from "./contract-places";

type Typed = Exclude<QuotationField, "work_type" | "price">;
const places: Record<Typed, PlaceField> = {
  document_date: { label: "วันที่ใบเสนอราคา", max: 10, kind: "date" }, customer_name: { label: "ชื่อลูกค้า", max: 200, className: "w-full" }, customer_phone: { label: "เบอร์โทรลูกค้า", max: 80, kind: "tel", className: "w-full" },
  customer_address: { label: "ที่อยู่ลูกค้า", max: 2000, kind: "long" }, site_address: { label: "สถานที่ก่อสร้าง", max: 2000, kind: "long", hint: "เว้นว่างจะไม่พิมพ์บรรทัดนี้" },
  salesperson: { label: "ฝ่ายขาย / ผู้เสนอราคา", max: 200, className: "w-full" }, manager: { label: "ผู้จัดการ", max: 200, hint: "เว้นว่างได้" },
  model: { label: "แบบบ้าน", max: 200 }, stories: { label: "จำนวนชั้น", max: 3, kind: "numeric" }, bedrooms: { label: "ห้องนอน", max: 3, kind: "numeric" },
  kitchens: { label: "ห้องครัว", max: 3, kind: "numeric" }, bathrooms: { label: "ห้องน้ำ", max: 3, kind: "numeric" }, usable_area: { label: "พื้นที่ใช้สอย (ตร.ม.)", max: 13, kind: "decimal" },
  item: { label: "รายการที่", max: 200, kind: "long", hint: "ชื่อรายการ" }, detail: { label: "รายละเอียดที่", max: 3000, kind: "long", hint: "รายละเอียด" }, note: { label: "หมายเหตุที่", max: 1000, kind: "long", hint: "หมายเหตุ" },
  description: { label: "รายละเอียดขอบเขตงานเพิ่มเติม", max: 10000, kind: "long", hint: "เว้นว่างจะไม่พิมพ์หัวข้อนี้" }, exclusion: { label: "เงื่อนไขข้อที่", max: 2000, kind: "long" },
  footnote: { label: "หมายเหตุท้ายใบเสนอราคา", max: 3000, kind: "long", hint: "เว้นว่างจะไม่พิมพ์หัวข้อนี้" },
};
const workTypes = ["รับสร้างบ้าน", "ต่อเติม", "ปรับปรุง", "อื่นๆ"] as const;
const maxRows = 50;
const isHouse = (name: Typed): name is HouseKey => ["model", "stories", "bedrooms", "kitchens", "bathrooms", "usable_area"].includes(name);
const isSpec = (name: Typed): name is keyof SpecRow => ["item", "detail", "note"].includes(name);
const replaceAt = <Row,>(rows: Row[], at: number, row: Row) => rows.map((kept, index) => index === at ? row : kept);
const tick = cn(fill, "me-1.5 inline-flex cursor-pointer items-center gap-2 align-middle text-sm font-normal has-checked:font-bold");

function valueOf(draft: QuotationDraft, name: Typed, at: number) {
  if (isHouse(name)) return draft.house[name];
  if (isSpec(name)) return draft.specs[at][name];
  if (name === "exclusion") return draft.exclusions[at];
  return name === "description" ? draft.description : draft.paper[name];
}
function typed(draft: QuotationDraft, name: Typed, at: number, value: string): QuotationDraft {
  if (isHouse(name)) return { ...draft, house: { ...draft.house, [name]: value } };
  if (isSpec(name)) return { ...draft, specs: replaceAt(draft.specs, at, { ...draft.specs[at], [name]: value }) };
  if (name === "exclusion") return { ...draft, exclusions: replaceAt(draft.exclusions, at, value) };
  return name === "description" ? { ...draft, description: value } : { ...draft, paper: { ...draft.paper, [name]: value } };
}

/** The blue places of a quotation, put where the printed one has its values. `wrong` holds the ids of the places that stop it from being saved. */
export function quotationPlaces(draft: QuotationDraft, onChange: (draft: QuotationDraft) => void, wrong: Set<string>): QuotationEdit {
  /** A row that was added or removed is on the paper before the focus moves. */
  function reshape(next: QuotationDraft, goTo: string) { flushSync(() => onChange(next)); goToPlace(goTo); }
  function place(name: QuotationField, at?: number): ReactNode {
    const id = `quote-${name}${at === undefined ? "" : `-${at}`}`, isBlank = wrong.has(id);
    if (name === "work_type") return <span role="group" aria-label="ประเภทงาน">{workTypes.map(type => <label key={type} className={tick}>
      <input type="checkbox" checked={draft.paper.work_type === type} onChange={event => onChange({ ...draft, paper: { ...draft.paper, work_type: event.target.checked ? type : "" } })} />{type}</label>)}</span>;
    if (name === "price") return <>{!draft.isUnpriced && <>ราคาก่อสร้าง <MoneyInput id={id} name="quotation_price" aria-label="ราคาก่อสร้าง (บาท)" aria-invalid={isBlank || undefined} value={draft.price}
      className={cn("w-40", isBlank && "border-dashed border-warn-ink bg-warn-tint")} onChange={price => onChange({ ...draft, price })} /> บาท </>}{draft.isUnpriced && "ประมาณราคา · "}
      <label className={tick}><input type="checkbox" checked={draft.isUnpriced} onChange={event => onChange({ ...draft, isUnpriced: event.target.checked })} />ยังไม่ระบุราคา</label></>;
    const row = at ?? 0, text = <PaperPlace id={id} field={places[name]} at={at} value={valueOf(draft, name, row)} isBlank={isBlank} isWrong={isBlank} onChange={value => onChange(typed(draft, name, row, value))} />;
    if (name !== "item" && name !== "exclusion") return text;
    const isSpecRow = name === "item";
    return <span className="flex items-start gap-1">{text}<RemoveButton label={isSpecRow ? `ลบรายการที่ ${row + 1}` : `ลบเงื่อนไขข้อที่ ${row + 1}`} onClick={() => isSpecRow
      ? reshape({ ...draft, specs: draft.specs.filter((_, index) => index !== row) }, "quote-add-specs") : reshape({ ...draft, exclusions: draft.exclusions.filter((_, index) => index !== row) }, "quote-add-exclusions")} /></span>;
  }
  return { place,
    again: (name, shown) => <PaperLink id={`quote.${name}`} label={name in places ? `แก้${places[name as Typed].label}` : "แก้ค่านี้"} isOptional onGo={() => goToPlace(`quote-${name}`)}>{shown}</PaperLink>,
    add: list => { const isSpecs = list === "specs"; return <Button id={`quote-add-${list}`} type="button" variant="outline" size="auto" className="mt-2 justify-self-start self-start" disabled={draft[list].length >= maxRows}
      onClick={() => reshape(isSpecs ? { ...draft, specs: [...draft.specs, { item: "", detail: "", note: "" }] } : { ...draft, exclusions: [...draft.exclusions, ""] }, `quote-${isSpecs ? "item" : "exclusion"}-${draft[list].length}`)}>
      <Plus aria-hidden="true" />{isSpecs ? "เพิ่มรายการ" : "เพิ่มเงื่อนไข"}</Button>; },
  };
}
