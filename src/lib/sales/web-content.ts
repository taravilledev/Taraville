import { z } from "zod";

// Web content rows from sales_web_contents (ADR 0078). Only website.manage holders load them.
export const webStatuses = { draft: "ร่าง", published: "เผยแพร่", hidden: "ซ่อน" } as const;
export const webImageKinds = { hero: "รูปหลัก", gallery: "แกลเลอรี", plan: "แปลนรายชั้น", site_plan: "ผังโครงการ" } as const;
export type WebStatus = keyof typeof webStatuses;
export type WebImageKind = keyof typeof webImageKinds;

const status = z.enum(["draft", "published", "hidden"]);
export const webImageSchema = z.object({
  path: z.string(), kind: z.enum(["hero", "gallery", "plan", "site_plan"]),
  caption: z.string(), alt: z.string(), floor: z.number().int().nullable().optional(),
});
export type WebImage = z.infer<typeof webImageSchema>;
const common = {
  target_id: z.uuid(), status, tagline: z.string(), description: z.string(), highlights: z.string().array(),
  images: webImageSchema.array(), version: z.number().int().positive(),
};
export const houseModelWebSchema = z.object({ ...common, starting_price_cents: z.string().regex(/^\d+$/).nullable() });
export const developmentWebSchema = z.object({ ...common, slug: z.string(), map_url: z.string().nullable(), facilities: z.string().array() });
export const webContentsSchema = z.object({ house_models: houseModelWebSchema.array(), developments: developmentWebSchema.array() });
export type HouseModelWeb = z.infer<typeof houseModelWebSchema>;
export type DevelopmentWeb = z.infer<typeof developmentWebSchema>;
export type WebContents = z.infer<typeof webContentsSchema>;
