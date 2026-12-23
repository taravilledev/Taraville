const formatter = new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

// Dates arrive as ISO yyyy-mm-dd; render them as Buddhist-era Thai dates and fall back to the raw value.
export function formatDate(iso: string): string {
  const date = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(date.getTime()) ? iso : formatter.format(date);
}

const longFormatter = new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
/** 23 ธันวาคม 2569, as a contract is dated. */
export const formatLongDate = (iso: string) => longFormatter.format(new Date(`${iso.slice(0, 10)}T12:00:00Z`));

// Whole years from an ISO birth date to an ISO date; null when either is missing or invalid (ADR 0088: age is printed, birth date is stored).
export function ageOn(birth: string | undefined, on: string): number | null {
  const [by, bm, bd] = (birth ?? "").split("-").map(Number); const [y, m, d] = on.slice(0, 10).split("-").map(Number);
  if (!by || !bm || !bd || !y || !m || !d) return null;
  const age = y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
  return age >= 0 ? age : null;
}

// Today's ISO date for the company, whatever the server's time zone.
export const todayInBangkok = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

// Same day n months later in ISO; a day past the month's end becomes its last day (31 Jan + 1 → 28/29 Feb).
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(d, last))).toISOString().slice(0, 10);
}
