import { cacheLife } from "next/cache";
import { z } from "zod";
import { supabaseConfig } from "@/lib/supabase/config";

const noticeSchema = z.object({
  version: z.string().min(1),
  company: z.string(),
  address: z.string(),
  contact: z.string(),
  sections: z.array(z.object({ heading: z.string(), text: z.string() })),
  choices: z.object({ followup_requested: z.string() }),
});
export type WebNotice = z.infer<typeof noticeSchema>;

// Current web privacy notice from the database, so the page, the form and the stored snapshot share one text (ADR 0083 §5).
// A failure throws, so it is never cached as an empty notice.
export async function getWebNotice(): Promise<WebNotice> {
  "use cache";
  cacheLife("hours");
  const { url, key } = supabaseConfig();
  const response = await fetch(`${url}/rest/v1/rpc/web_privacy_notice_current`, {
    method: "POST",
    headers: { apikey: key, "Content-Type": "application/json" },
    body: JSON.stringify({ p_brand: "BAAN_KUNAPAP" }),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`web_privacy_notice_current failed: ${response.status}`);
  return noticeSchema.parse(await response.json());
}
