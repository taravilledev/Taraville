import { cacheLife, cacheTag } from "next/cache";
import { supabaseConfig } from "@/lib/supabase/config";
import { houseModelCardsSchema, houseModelDetailSchema, type HouseModelCard, type HouseModelDetail } from "./house-model-schema";

export const HOUSE_MODELS_TAG = "web-house-models:BAAN_KUNAPAP";

// Cookie-less anon read (ADR 0081 §4–5). A failure throws so it is never cached as an empty list.
export async function getHouseModels(): Promise<HouseModelCard[]> {
  "use cache";
  cacheTag(HOUSE_MODELS_TAG);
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
  cacheTag(HOUSE_MODELS_TAG);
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
