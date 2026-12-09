import { cacheLife, cacheTag, updateTag } from "next/cache";
import { supabaseConfig } from "@/lib/supabase/config";
import { houseModelCardsSchema, houseModelDetailSchema, type HouseModelCard, type HouseModelDetail } from "./house-model-schema";

// One tag per brand; the back-office save actions call updateTag with it (ADR 0081 §4).
export const houseModelsTag = (brand: string) => `web-house-models:${brand}`;

// Server Actions only (updateTag). Both brands: a save may move a model between brands, and a spare expiry costs nothing.
export function expireHouseModels() {
  for (const brand of ["BAAN_KUNAPAP", "TARAVILLE"]) updateTag(houseModelsTag(brand));
}

// Cookie-less anon read (ADR 0081 §4–5). A failure throws so it is never cached as an empty list.
export async function getHouseModels(): Promise<HouseModelCard[]> {
  "use cache";
  cacheTag(houseModelsTag("BAAN_KUNAPAP"));
  cacheLife("hours");
  const { url, key } = supabaseConfig();
  const response = await fetch(`${url}/rest/v1/rpc/web_house_models`, {
    method: "POST",
    headers: { apikey: key, "Content-Type": "application/json" },
    body: JSON.stringify({ p_brand: "BAAN_KUNAPAP" }),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`web_house_models failed: ${response.status}`);
  return houseModelCardsSchema.parse(await response.json());
}

// `null` = unknown, draft, hidden or inactive. Shares the list's tag so one invalidation refreshes both.
export async function getHouseModel(slug: string): Promise<HouseModelDetail | null> {
  "use cache";
  cacheTag(houseModelsTag("BAAN_KUNAPAP"));
  cacheLife("hours");
  const { url, key } = supabaseConfig();
  const response = await fetch(`${url}/rest/v1/rpc/web_house_model`, {
    method: "POST",
    headers: { apikey: key, "Content-Type": "application/json" },
    body: JSON.stringify({ p_brand: "BAAN_KUNAPAP", p_slug: slug }),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`web_house_model failed: ${response.status}`);
  return houseModelDetailSchema.nullable().parse(await response.json());
}
