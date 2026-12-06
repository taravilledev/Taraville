export const PHONE_PATTERN = String.raw`\+?(?:[0-9][ .\-]*){6,14}[0-9]`;
export const PHONE_HINT = "กรอกเบอร์โทร 7–15 หลัก ใช้ + นำหน้าเบอร์ต่างประเทศได้";

export function dialablePhone(value: string) {
  const phone = value.trim();
  return new RegExp(`^(?:${PHONE_PATTERN})$`).test(phone) ? phone.replace(/[ .-]/g, "") : null;
}

/** Printed form `xxx-xxx-4567`: only the last 4 digits survive; empty stays empty, under 4 digits shows none. */
export function maskPhone(value: string | null | undefined) {
  const digits = (value ?? "").replace(/\D/g, "");
  if (!digits) return "";
  return `xxx-xxx-${digits.length < 4 ? "xxxx" : digits.slice(-4)}`;
}
