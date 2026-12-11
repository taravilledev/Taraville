import { createHash } from "node:crypto";
import { z } from "zod";
// @ts-expect-error Node runs enquiry.check.mts directly and needs the extension.
import { PHONE_HINT, PHONE_PATTERN } from "../walkin/phone.ts";

// Website enquiry form (ADR 0083 §4–5). Pure parts only: schema, honeypot, IP hash, RPC response mapping.
export const FIELD_NAMES = ["name", "phone", "line_id", "model_code", "message", "followup"] as const;
export type FieldName = (typeof FIELD_NAMES)[number];
export type EnquiryValues = { name: string; phone: string; line_id: string; model_code: string; message: string; followup: boolean };
export type EnquiryResult =
  | { status: "idle" }
  | { status: "ok" }
  | { status: "rate_limited" | "unavailable"; values: EnquiryValues }
  | { status: "invalid"; values: EnquiryValues; errors: Partial<Record<FieldName, string>> };

export const HONEYPOT_FIELD = "website";
const phoneRule = new RegExp(`^(?:${PHONE_PATTERN})$`);

export const enquirySchema = z.object({
  name: z.string().trim().min(1, "กรุณากรอกชื่อ").max(200, "ชื่อยาวเกิน 200 ตัวอักษร"),
  phone: z.string().trim().regex(phoneRule, PHONE_HINT),
  // optional fields may be absent from the form (model_code only exists with a valid ?model=)
  line_id: z.string().trim().max(100, "LINE ID ยาวเกิน 100 ตัวอักษร").default(""),
  model_code: z.string().trim().max(64).default(""),
  message: z.string().trim().max(500, "ข้อความยาวเกิน 500 ตัวอักษร").default(""),
  followup: z.literal("on", { error: "กรุณาติ๊กเพื่อให้เจ้าหน้าที่ติดต่อกลับ" }),
  request_id: z.uuid(),
  // the version the visitor was shown; the RPC accepts only the current or previous one
  notice_version: z.string().trim().min(1).max(64),
});

const text = (form: FormData, key: string) => { const value = form.get(key); return typeof value === "string" ? value : ""; };

// What the visitor typed, echoed back so a refused form keeps it.
export function readValues(form: FormData): EnquiryValues {
  return { name: text(form, "name"), phone: text(form, "phone"), line_id: text(form, "line_id"), model_code: text(form, "model_code"),
    message: text(form, "message"), followup: text(form, "followup") === "on" };
}

export const isHoneypotFilled = (form: FormData) => text(form, HONEYPOT_FIELD).trim() !== "";

type Headers = { get(name: string): string | null };
export function clientIp(headers: Headers): string | null {
  const real = headers.get("x-real-ip")?.trim();
  if (real) return real;
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
}

export const ipHash = (salt: string, ip: string | null) => ip ? createHash("sha256").update(`${salt}:${ip}`).digest("hex") : null;

// RPC answer -> UI result. Anything unexpected is `unavailable`, so the visitor is sent to phone / LINE.
export function mapRpcResponse(status: number, body: unknown, values: EnquiryValues): EnquiryResult {
  if (status >= 200 && status < 300) return { status: "ok" };
  if (status === 429) return { status: "rate_limited", values };
  if (status === 400) {
    const message = body && typeof body === "object" && "message" in body ? String(body.message) : "";
    if (message === "invalid_contact") return { status: "invalid", values, errors: { phone: PHONE_HINT } };
    if (message === "invalid_message") return { status: "invalid", values, errors: { message: "ข้อความยาวเกิน 500 ตัวอักษร" } };
    if (message === "invalid_model") return { status: "invalid", values, errors: { model_code: "แบบบ้านที่เลือกไม่พร้อมแสดงแล้ว กรุณาส่งอีกครั้ง" } };
  }
  return { status: "unavailable", values };
}
