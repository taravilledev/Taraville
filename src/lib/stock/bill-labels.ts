import { formatMoney } from "@/lib/sales/money";

// Labels shared by the bill screens (server and client).
export const vatModeLabel = { none: "ไม่มี VAT", included: "รวม VAT แล้ว", added: "บวก VAT" } as const;
export const billStateLabel = { draft: "ร่าง", confirmed: "ยืนยันแล้ว", reversed: "กลับรายการแล้ว" } as const;

/** Satang digit string, possibly negative (discounts), as baht text. */
export const signedMoney = (cents: string) => cents.startsWith("-") ? `-${formatMoney(cents.slice(1))}` : formatMoney(cents);
