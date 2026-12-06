// Pure parsing for the opening count and settings forms. The RPCs validate again; this only turns form text into what they take.

/** "7" or "7.25" (percent, at most 2 decimals, 0-100) to basis points; null when it is not that. */
export function percentToBp(text: string): number | null {
  const match = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  const bp = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return bp <= 10000 ? bp : null;
}

/** Basis points to the percent text shown in the field: 700 -> "7", 725 -> "7.25". */
export const bpToPercent = (bp: number) => String(bp / 100);

/** A quantity as the RPC takes it: digits with at most `decimals` places, above zero; otherwise null. */
export function parseQuantity(text: string, decimals: number): string | null {
  const value = text.trim();
  const match = /^(\d{1,15})(?:\.(\d{1,3}))?$/.exec(value);
  if (!match || (match[2]?.length ?? 0) > decimals || Number(value) <= 0) return null;
  return value;
}

/** Pre-VAT cost per unit for display only: satang digit string over a quantity, in baht. */
export function unitCostBaht(preVatCents: string, quantity: string): string {
  const cost = Number(preVatCents) / 100 / Number(quantity);
  return new Intl.NumberFormat("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(cost);
}

/** A date or timestamp for the screens, in Thai, on the Bangkok calendar day. */
export const formatThaiDate = (value: string) => new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeZone: "Asia/Bangkok" }).format(new Date(value));

/** Baht text for a money field from a satang digit string: "12345" -> "123.45"; null stays empty (a missing cost). */
export const satangToBaht = (cents: string | null) => cents === null ? "" : `${BigInt(cents) / BigInt(100)}.${(BigInt(cents) % BigInt(100)).toString().padStart(2, "0")}`;
