// Unit price as printed on a bill: baht with up to 4 decimals, sent to SQL as a digit string in 1/100 satang (41.3333 -> "413333").

/** "41.3333" or "41" to the digit string the RPC takes; null when it is not a non-negative amount with at most 4 decimals. */
export function parseUnitPrice(text: string): string | null {
  const match = /^(\d{1,8})(?:\.(\d{1,4}))?$/.exec(text.trim());
  if (!match) return null;
  return String(BigInt(match[1] + (match[2] ?? "").padEnd(4, "0")));
}

/** Digit string in 1/100 satang back to baht text without trailing zeros past 2 decimals: "413333" -> "41.3333", "100000" -> "1000.00". */
export function formatUnitPrice(centi: string): string {
  const value = BigInt(centi);
  const whole = value / BigInt(10000);
  const fraction = (value % BigInt(10000)).toString().padStart(4, "0");
  return `${whole}.${fraction.endsWith("00") ? fraction.slice(0, 2) : fraction.endsWith("0") ? fraction.slice(0, 3) : fraction}`;
}

/** Client-side line amount in satang for display only, same rounding as the server (half away from zero): quantity x price / 100. */
export function lineSatang(quantity: string, centi: string): string | null {
  const match = /^(\d{1,12})(?:\.(\d{1,3}))?$/.exec(quantity.trim());
  if (!match || !/^\d+$/.test(centi)) return null;
  const scaled = BigInt(match[1] + (match[2] ?? "").padEnd(3, "0")) * BigInt(centi); // quantity x 1000 x price
  return String((scaled + BigInt(50000)) / BigInt(100000)); // divide by 1000 x 100, round half up (amounts are non-negative)
}
