import { formatMoney } from "@/lib/sales/money";
import { satangToBaht } from "./opening-input";

// Labels shared by the bill screens (server and client).
export const vatModeLabel = { none: "ไม่มี VAT", included: "รวม VAT แล้ว", added: "บวก VAT" } as const;
export const billStateLabel = { draft: "ร่าง", confirmed: "ยืนยันแล้ว", reversed: "ยกเลิกแล้ว" } as const;

/** The same amount as a plain number for a spreadsheet: "-1234.50". */
export const plainBaht = (cents: string) => cents.startsWith("-") ? `-${satangToBaht(cents.slice(1))}` : satangToBaht(cents);

/** Satang digit string, possibly negative (discounts), as baht text. */
export const signedMoney = (cents: string) => cents.startsWith("-") ? `-${formatMoney(cents.slice(1))}` : formatMoney(cents);
