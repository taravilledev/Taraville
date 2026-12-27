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

type VatMode = "none" | "included" | "added";
const [ZERO, ONE_BAHT] = [BigInt(0), BigInt(100)];

/** VAT of one line in satang, half away from zero; a discount line is negative. */
function lineVat(mode: VatMode, rateBp: number, line: string): bigint {
  if (mode === "none") return ZERO;
  const [base, two] = [BigInt(mode === "added" ? 10000 : 10000 + rateBp), BigInt(2)];
  const product = BigInt(line) * BigInt(rateBp) * two;
  return (product + (product < ZERO ? -base : base)) / (base * two);
}

/** VAT of a bill in satang, rounded line by line like private.stock_bill_price. */
export const billVat = (mode: "included" | "added", rateBp: number, lines: string[]): string =>
  lines.reduce((sum, line) => sum + lineVat(mode, rateBp, line), ZERO).toString();

export type BillLineCents = { kind: "material" | "expense" | "discount"; cents: string };
/** The sums of a bill as private.stock_bill_price stores them, for a form that is not saved yet. A VAT figure up to 1 baht off goes to the largest line; further off is `isVatOff`, which the server refuses to confirm. `lines` are the amounts including VAT. */
export function billAmounts(mode: VatMode, rateBp: number, invoiceVat: string, lines: BillLineCents[]) {
  const vats = lines.map(line => lineVat(mode, rateBp, line.cents));
  const invoice = mode === "none" ? ZERO : BigInt(invoiceVat);
  const difference = invoice - vats.reduce((sum, vat) => sum + vat, ZERO);
  let target = -1;
  lines.forEach((line, index) => { if (line.kind !== "discount" && (target < 0 || BigInt(line.cents) > BigInt(lines[target].cents))) target = index; });
  const isVatOff = difference !== ZERO && (target < 0 || difference > ONE_BAHT || difference < -ONE_BAHT || vats[target] + difference < ZERO);
  if (!isVatOff && target >= 0) vats[target] += difference;
  const withVat = lines.map((line, index) => mode === "added" ? BigInt(line.cents) + vats[index] : BigInt(line.cents));
  const preVat = withVat.reduce((sum, cents, index) => sum + cents - vats[index], ZERO);
  return { preVat: preVat.toString(), vat: invoice.toString(), total: (preVat + invoice).toString(), difference: difference.toString(), isVatOff, lines: withVat.map(String) };
}

/** Where a bill's money goes, including VAT: one entry per Project, then `warehouse` (goods), `overhead` (other lines without a Project) and `excluded` (counted in the opening balance). */
export function centsByPlace(lines: { kind: BillLineCents["kind"]; projectId: string | null; isExcluded?: boolean; cents: string }[]): { place: string; cents: string }[] {
  const sums = new Map<string, bigint>();
  for (const line of lines) {
    const place = line.isExcluded ? "excluded" : line.projectId || (line.kind === "material" ? "warehouse" : "overhead");
    sums.set(place, (sums.get(place) ?? ZERO) + BigInt(line.cents));
  }
  const last = ["warehouse", "overhead", "excluded"];
  return [...sums].map(([place, cents]) => ({ place, cents: cents.toString() })).sort((a, b) => last.indexOf(a.place) - last.indexOf(b.place));
}
/** Staff name plots "1" or "แปลง 1": the word is written once either way. */
export const plotLabel = (name: string) => name.startsWith("แปลง") ? name : `แปลง ${name}`;
export const placeLabel: Record<string, string> = { warehouse: "เข้าคลัง", overhead: "ค่าใช้จ่ายคลัง", excluded: "นับในยอดยกมาแล้ว" };
