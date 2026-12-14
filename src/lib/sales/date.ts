const formatter = new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

// Dates arrive as ISO yyyy-mm-dd; render them as Buddhist-era Thai dates and fall back to the raw value.
export function formatDate(iso: string): string {
  const date = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(date.getTime()) ? iso : formatter.format(date);
}

// Whole years from an ISO birth date to an ISO date; null when either is missing or invalid (ADR 0088: age is printed, birth date is stored).
export function ageOn(birth: string | undefined, on: string): number | null {
  const [by, bm, bd] = (birth ?? "").split("-").map(Number); const [y, m, d] = on.slice(0, 10).split("-").map(Number);
  if (!by || !bm || !bd || !y || !m || !d) return null;
  const age = y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
  return age >= 0 ? age : null;
}
