import { z } from "zod";

const blank = z.literal("").transform(() => null);
const count = (min: number, max: number) => blank.or(z.string().regex(/^\d{1,3}$/).transform(Number).pipe(z.number().int().min(min).max(max)));
const measure = blank.or(z.string().regex(/^\d{1,7}(?:\.\d{1,2})?$/).transform(Number).pipe(z.number().positive()));

export const houseModelFields = z.object({
  brand: z.enum(["BAAN_KUNAPAP", "TARAVILLE"]),
  code: z.string().trim().regex(/^[A-Za-z0-9-]{1,40}$/),
  name: z.string().trim().min(1).max(200),
  series: z.string().trim().max(100),
  storeys: count(1, 10), bedrooms: count(0, 50), bathrooms: count(0, 50), parking: count(0, 50),
  usable_area_m2: measure, min_land_wah2: measure, frontage_m: measure, depth_m: measure,
});
const keys = Object.keys(houseModelFields.shape) as (keyof typeof houseModelFields.shape)[];

// FormData → sales_save_house_model arguments; null when a field fails (the inputs carry the same limits for the browser's own messages).
export function houseModelArgs(form: FormData) {
  const parsed = houseModelFields.safeParse(Object.fromEntries(keys.map(key => [key, form.get(key) ?? ""])));
  if (!parsed.success) return null;
  const { brand, code, name, series, ...rest } = parsed.data;
  return {
    p_brand: brand, p_code: code, p_name: name, p_series: series,
    ...Object.fromEntries(Object.entries(rest).map(([key, value]) => ["p_" + key, value])),
    p_is_active: form.get("is_active") === "on",
  };
}
