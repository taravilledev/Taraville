import { z } from "zod";

// Card contract of public.web_house_models (docs/sales/plan-website-content.md §5a "As built"): null fields are omitted, so they are optional here.
export const houseModelCardSchema = z.object({
  slug: z.string().min(1),
  code: z.string().min(1),
  brand: z.string().min(1),
  name: z.string().min(1),
  series: z.string().optional(),
  storeys: z.number().optional(),
  bedrooms: z.number().optional(),
  bathrooms: z.number().optional(),
  parking: z.number().optional(),
  usable_area_m2: z.number().optional(),
  min_land_wah2: z.number().optional(),
  tagline: z.string().optional(),
  starting_price: z.number().optional(),
  hero: z.object({ path: z.string(), alt: z.string().optional(), caption: z.string().optional() }).optional(),
});

export const houseModelCardsSchema = z.array(houseModelCardSchema);
export type HouseModelCard = z.infer<typeof houseModelCardSchema>;

const houseModelImageSchema = z.object({
  path: z.string().min(1),
  kind: z.enum(["hero", "gallery", "plan"]),
  alt: z.string().optional(),
  caption: z.string().optional(),
  floor: z.number().int().optional(), // plans only
});

// Detail contract of public.web_house_model: the card plus the fields below; `null` (unknown or not visible) is handled by the caller.
export const houseModelDetailSchema = houseModelCardSchema.extend({
  frontage_m: z.number().optional(),
  depth_m: z.number().optional(),
  description: z.string().optional(),
  highlights: z.array(z.string()).optional(),
  images: z.array(houseModelImageSchema).optional(),
});
export type HouseModelImage = z.infer<typeof houseModelImageSchema>;
export type HouseModelDetail = z.infer<typeof houseModelDetailSchema>;
