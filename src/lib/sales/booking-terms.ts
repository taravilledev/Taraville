import { parseMoney } from "./money";

export const termFields = ["payment_method", "mortgage", "booking", "booking_date", "contract", "contract_date", "down", "down_count", "down_date"] as const;
export type BookingTerms = Record<(typeof termFields)[number], string>;
const amountNames = { booking: "ยอดจอง", contract: "ยอดวันทำสัญญา", down: "ยอดดาวน์รวม", mortgage: "ยอดยื่นกู้" };

/** Cents of an amount being typed: "0" while it is blank, null while it is not an amount. */
export function typedCents(text: string) {
  if (!text.trim()) return "0";
  try { return parseMoney(text.trim()); } catch { return null; }
}

/** What is typed on a booking summary, worked out the way it is saved: its amounts, what is left for the transfer day, and what to settle first. */
export function readTerms(terms: BookingTerms, totalCents: string) {
  const typed = { booking: typedCents(terms.booking), contract: typedCents(terms.contract), down: typedCents(terms.down), mortgage: terms.payment_method === "loan" ? typedCents(terms.mortgage) : "0" };
  const cents = { booking: typed.booking ?? "0", contract: typed.contract ?? "0", down: typed.down ?? "0", mortgage: typed.mortgage ?? "0" };
  const left = BigInt(totalCents) - BigInt(cents.booking) - BigInt(cents.contract) - BigInt(cents.down);
  const count = /^[1-9]\d?$/.test(terms.down_count.trim()) ? Number(terms.down_count) : null;
  const wrong = (Object.keys(amountNames) as (keyof typeof amountNames)[]).find(key => typed[key] === null);
  const problem: { why: string; field: (typeof termFields)[number] } | null = !terms.payment_method ? { why: "เลือกวิธีชำระ", field: "payment_method" }
    : wrong ? { why: `${amountNames[wrong]}ต้องเป็นตัวเลข ทศนิยมไม่เกิน 2 ตำแหน่ง`, field: wrong }
    : cents.booking === "0" ? { why: "ใส่ยอดจองมากกว่า 0 บาท", field: "booking" }
    : terms.down_count.trim() && !count ? { why: "จำนวนงวดดาวน์ต้องเป็นตัวเลข 1 ถึง 99", field: "down_count" }
    : cents.down !== "0" && !count ? { why: "ใส่จำนวนงวดดาวน์ ให้ตรงกับยอดดาวน์รวม", field: "down_count" }
    : cents.down === "0" && count ? { why: "ใส่ยอดดาวน์รวม หรือลบจำนวนงวดดาวน์ออก", field: "down" }
    : left < BigInt(0) ? { why: "ยอดที่เก็บก่อนโอนมากกว่าราคาบ้าน", field: cents.down !== "0" ? "down" : cents.contract !== "0" ? "contract" : "booking" } : null;
  return { cents, count, problem, balanceCents: left > BigInt(0) ? left.toString() : "0" };
}
