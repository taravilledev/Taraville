import { supabaseConfig } from "@/lib/supabase/config";

// Public `website-media` bucket (ADR 0078 §7); next.config `images.remotePatterns` allows exactly this path.
export function mediaUrl(path: string): string {
  return `${supabaseConfig().url}/storage/v1/object/public/website-media/${path}`;
}
