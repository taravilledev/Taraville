import { z } from "zod";

export const slugPattern = "[a-z0-9]+(-[a-z0-9]+)*";
const lines = (max: number) => z.string().transform(value => value.split(/\r?\n/).map(line => line.trim()).filter(Boolean))
  .pipe(z.string().max(200).array().max(max));
const image = z.object({
  path: z.string().max(300), kind: z.enum(["hero", "gallery", "plan", "site_plan"]),
  caption: z.string().trim().max(200), alt: z.string().trim().max(300),
  floor: z.number().int().min(1).max(99).nullable().optional(),
});
const images = z.string().transform((value, ctx) => {
  try { return JSON.parse(value || "[]") as unknown; } catch { ctx.addIssue({ code: "custom", message: "invalid images" }); return z.NEVER; }
}).pipe(image.array().max(40));
const common = z.object({
  status: z.enum(["draft", "published", "hidden"]),
  tagline: z.string().trim().max(200), description: z.string().trim().max(5000),
  highlights: lines(20), images,
});
const houseModel = common.extend({
  // Baht text; the action turns it into cents with parseMoney (kept out of here so node can run the check without path aliases).
  starting_price: z.string().trim().transform(value => value.replaceAll(",", ""))
    .refine(value => !value || (/^\d{1,15}(\.\d{1,2})?$/.test(value) && /[1-9]/.test(value))).transform(value => value || null),
});
const development = common.extend({
  slug: z.string().trim().toLowerCase().regex(new RegExp(`^${slugPattern}$`)).max(80),
  map_url: z.string().trim().max(2000).refine(value => !value || /^https:\/\/\S+$/.test(value)).transform(value => value || null),
  facilities: lines(30),
});

const read = (form: FormData, keys: string[]) => Object.fromEntries(keys.map(key => [key, form.get(key) ?? ""]));

// FormData → sales_save_web_content arguments (without identity); null when a field fails.
export function webContentArgs(kind: "house_model" | "development", form: FormData) {
  const schema = kind === "house_model" ? houseModel : development;
  const parsed = schema.safeParse(read(form, Object.keys(schema.shape)));
  if (!parsed.success) return null;
  const data = parsed.data as z.infer<typeof common> & Partial<z.infer<typeof houseModel> & z.infer<typeof development>>;
  return {
    p_kind: kind, p_status: data.status, p_tagline: data.tagline, p_description: data.description, p_highlights: data.highlights,
    p_images: data.images, startingPrice: data.starting_price ?? null,
    p_slug: data.slug ?? null, p_map_url: data.map_url ?? null, p_facilities: data.facilities ?? [],
  };
}
