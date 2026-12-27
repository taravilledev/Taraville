import { z } from "zod";

const count = z.string().regex(/^\d{0,3}$/);
export const houseBriefSchema = z.object({
  model: z.string().trim().max(200),
  stories: count,
  bedrooms: count,
  living_rooms: count,
  bathrooms: count,
  kitchens: count,
  roof: z.string().trim().max(200),
  usable_area: z.string().regex(/^(?:\d{1,9}(?:\.\d{1,3})?)?$/),
  budget: z.string().trim().max(200),
  payment_method: z.enum(["", "เงินสด", "สินเชื่อธนาคาร"]),
  layout: z.string().trim().max(1000),
});
export const houseBriefFields = [
  { key: "model", label: "แบบบ้าน" },
  { key: "stories", label: "จำนวนชั้น", mode: "numeric" },
  { key: "bedrooms", label: "ห้องนอน", mode: "numeric" },
  { key: "living_rooms", label: "ห้องรับแขก", mode: "numeric" },
  { key: "bathrooms", label: "ห้องน้ำ", mode: "numeric" },
  { key: "kitchens", label: "ห้องครัว", mode: "numeric" },
  { key: "roof", label: "ลักษณะหลังคา" },
  { key: "usable_area", label: "พื้นที่ใช้สอย (ตร.ม.)", mode: "decimal" },
  { key: "budget", label: "งบก่อสร้าง (บาท)" },
  { key: "payment_method", label: "วิธีชำระเงิน" },
  { key: "layout", label: "ฟังก์ชันเพิ่มเติม" },
] as const satisfies readonly { key: keyof z.infer<typeof houseBriefSchema>; label: string; mode?: "numeric" | "decimal" }[];

/** A catalog model as people read it: its code, then its name when that says more. */
export const modelLabel = (model: { code: string; name: string }) => [...new Set([model.code, model.name])].join(" ");

// ADR 0082 §4: picking a model fills only empty fields. A value the form itself filled (`formFilled`) and the user has
// not touched counts as empty, so switching models replaces the old model's values. A model value that is null is skipped.
export type BriefModel = { code: string; name: string; storeys: number | null; bedrooms: number | null; bathrooms: number | null; usable_area_m2: string | null };
export const modelFillKeys = ["model", "stories", "bedrooms", "bathrooms", "usable_area"] as const;
export type ModelFillKey = typeof modelFillKeys[number];
export type ModelFillValues = Record<ModelFillKey, string>;

export function fillFromModel(model: BriefModel | null, values: ModelFillValues, formFilled: Partial<ModelFillValues>) {
  const next = { ...values }, filled: ModelFillKey[] = [], kept: ModelFillKey[] = [], filledNow = { ...formFilled };
  if (model) {
    const wanted: Record<ModelFillKey, string | null> = { model: modelLabel(model).slice(0, 200), stories: model.storeys?.toString() ?? null, bedrooms: model.bedrooms?.toString() ?? null,
      bathrooms: model.bathrooms?.toString() ?? null, usable_area: model.usable_area_m2 === null ? null : String(Number(model.usable_area_m2)) };
    for (const key of modelFillKeys) {
      const value = wanted[key];
      if (value === null) continue;
      if (values[key] === "" || values[key] === formFilled[key]) { next[key] = value; filledNow[key] = value; filled.push(key); } else kept.push(key);
    }
  }
  return { values: next, formFilled: filledNow, filled, kept };
}
