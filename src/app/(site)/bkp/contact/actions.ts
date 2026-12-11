"use server";
import { headers } from "next/headers";
import { clientIp, enquirySchema, type EnquiryResult, type FieldName, ipHash, isHoneypotFilled, mapRpcResponse, readValues } from "@/lib/site/enquiry";
import { supabaseConfig } from "@/lib/supabase/config";

// Anonymous submit (ADR 0083 §4): publishable key + server-only gate, never the session or the service role. Personal data is never logged.
export async function submitEnquiry(_previous: EnquiryResult, form: FormData): Promise<EnquiryResult> {
  if (isHoneypotFilled(form)) return { status: "ok" }; // a bot sees success and nothing is stored
  const values = readValues(form);
  const parsed = enquirySchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) {
    const errors: Partial<Record<FieldName, string>> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0] as FieldName | "request_id" | "notice_version";
      if (key !== "request_id" && key !== "notice_version") errors[key] ??= issue.message;
    }
    return Object.keys(errors).length > 0 ? { status: "invalid", values, errors } : { status: "unavailable", values };
  }
  // Without both secrets (Vercel Preview has neither) nothing is sent, so test submissions never reach the real inbox.
  const gate = process.env.WEB_ENQUIRY_GATE;
  const salt = process.env.WEB_ENQUIRY_IP_SALT;
  if (!gate || !salt) return { status: "unavailable", values };
  try {
    const { url, key } = supabaseConfig();
    const data = parsed.data;
    const response = await fetch(`${url}/rest/v1/rpc/web_submit_enquiry`, {
      method: "POST",
      headers: { apikey: key, "Content-Type": "application/json" },
      body: JSON.stringify({
        p_gate: gate, p_brand: "BAAN_KUNAPAP", p_full_name: data.name, p_phone: data.phone, p_line_id: data.line_id,
        p_model_code: data.model_code, p_message: data.message, p_notice_version: data.notice_version,
        p_ip_hash: ipHash(salt, clientIp(await headers())), p_request_id: data.request_id,
      }),
      signal: AbortSignal.timeout(15000),
      cache: "no-store",
    });
    return mapRpcResponse(response.status, await response.json().catch(() => null), values);
  } catch {
    return { status: "unavailable", values };
  }
}
