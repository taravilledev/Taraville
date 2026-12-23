"use client";

import { createBrowserClient } from "@supabase/ssr";
import { supabaseConfig } from "@/lib/supabase/config";

const extensions: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
export const EVIDENCE_ACCEPT = Object.keys(extensions).join(",");
export const EVIDENCE_RULE = "เลือก PDF, JPG, PNG หรือ WebP ขนาดไม่เกิน 10 MB";
export const isEvidenceFile = (file: File) => Boolean(extensions[file.type]) && file.size > 0 && file.size <= 10 * 1024 * 1024;

/** Uploads with the user's own session; the bucket policy and the attach RPC decide who may. Returns the path to attach, or null when refused. */
export async function uploadEvidence(ownerId: string, folder: "bill" | "payment", file: File): Promise<string | null> {
  const config = supabaseConfig();
  const path = `${ownerId}/${folder}/${crypto.randomUUID()}.${extensions[file.type]}`;
  const { error } = await createBrowserClient(config.url, config.key).storage.from("stock-evidence").upload(path, file, { upsert: false, contentType: file.type });
  return error ? null : path;
}
