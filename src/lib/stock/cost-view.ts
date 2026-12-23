// Labels and URL filters of the construction cost pages (ADR 0094). Pure: server, client and the check use it.

export const COST_GROUPS = ["labour", "material", "other"] as const;
export type CostGroup = (typeof COST_GROUPS)[number];
export const costGroupLabel: Record<CostGroup, string> = { labour: "ค่าแรง", material: "ค่าวัสดุ", other: "อื่น ๆ" };
/** Labour is the app's primary; the other two are the only colours that exist for this page (globals.css). */
export const costGroupFill: Record<CostGroup, string> = { labour: "bg-primary", material: "bg-cost-material", other: "bg-cost-other" };

export const COST_KINDS = ["development", "customer_house"] as const;
export type CostKind = (typeof COST_KINDS)[number];
export const costKindLabel: Record<CostKind, string> = { development: "โครงการ", customer_house: "รับสร้างบ้าน" };

/** private.company_code: the group's six books. */
export const companyLabel = {
  BAAN_KUNAPAP: "บ้านคุณภาพ เพชรบูรณ์", THARNTHONG: "ธารทอง พรอพเพอร์ตี้ แอนด์ คอนสตรัคชั่น", RUANGKIT_GROUP: "เรืองกิจธนวัฒน์ กรุ๊ป",
  RUANGKIT_LEASING: "เรืองกิจ ลิสซิง", THARAVILLE_JURISTIC: "นิติบุคคลหมู่บ้านจัดสรร ธาราวิลล์ เพชบุระ", SAPTHARALAND: "ทรัพย์ธาราแลนด์ แอนด์ พรอพเพอร์ตี้",
} as const;
export type CompanyCode = keyof typeof companyLabel;
export const COMPANY_CODES = Object.keys(companyLabel) as [CompanyCode, ...CompanyCode[]];

/** The sheet's two columns. A customer's house belongs to no company book, and the sheet writes "รับสร้างบ้าน" in both. */
export const companyText = (company: CompanyCode | null, kind: CostKind | null) =>
  company ? companyLabel[company] : kind === "customer_house" ? costKindLabel.customer_house : "";
export const kindText = (kind: CostKind | null) => (kind ? costKindLabel[kind] : "");

const thai = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("th-TH", { ...options, timeZone: "UTC" });
const shortDate = thai({ day: "numeric", month: "short", year: "2-digit" });
const monthYear = thai({ month: "long", year: "2-digit" });
/** "2024-12-14" as the sheet writes it: 14 ธ.ค. 67. */
export const thaiShortDate = (day: string) => shortDate.format(new Date(`${day}T00:00:00Z`));
/** "2024-12" as a month band: ธันวาคม 67. */
export const thaiMonth = (month: string) => monthYear.format(new Date(`${month}-01T00:00:00Z`));

export const ROW_STEP = 50;
const MAX_SHOWN = 2000;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const pick = <T extends string>(value: string | undefined, allowed: readonly T[]) => allowed.find(item => item === value);

export type CostFilters = {
  project?: string; company?: CompanyCode; kind?: CostKind; group?: CostGroup; category?: string; q?: string;
  /** Calendar year (2026) and month (12) of the claim or document date; a month alone means nothing and is dropped. */
  year?: number; month?: number;
  status?: "unpaid";
  view?: "payee";
  /** In the payee view, the payee whose rows are open. "" is the rows without a payee. */
  payee?: string;
  show: number;
};

export function parseCostFilters(raw: Record<string, string | string[] | undefined>): CostFilters {
  const one = (key: string) => { const value = raw[key]; return typeof value === "string" ? value : undefined; };
  const id = (key: string) => { const value = one(key); return value && uuid.test(value) ? value : undefined; };
  const show = Number(one("show"));
  const whole = (key: string, from: number, to: number) => { const value = Number(one(key)); return Number.isInteger(value) && value >= from && value <= to ? value : undefined; };
  const year = whole("year", 2000, 2100);
  return {
    project: id("project"), company: pick(one("company"), COMPANY_CODES), kind: pick(one("kind"), COST_KINDS), group: pick(one("group"), COST_GROUPS),
    category: id("category"), q: one("q")?.trim().slice(0, 100) || undefined, year, month: year && whole("month", 1, 12), status: pick(one("status"), ["unpaid"] as const), view: pick(one("view"), ["payee"] as const), payee: one("payee"),
    show: Number.isInteger(show) && show > ROW_STEP ? Math.min(show, MAX_SHOWN) : ROW_STEP,
  };
}

/** The page's own URL with some filters changed; `undefined` removes one. */
export function costHref(filters: CostFilters, patch: Partial<CostFilters> = {}, path = "/costs") {
  const { show, ...rest } = { ...filters, ...patch };
  const next = new URLSearchParams();
  // An empty payee is a real choice (rows without one), so only undefined drops a key.
  for (const [key, value] of Object.entries(rest)) if (value !== undefined) next.set(key, String(value));
  if (show > ROW_STEP) next.set("show", String(show));
  return next.size ? `${path}?${next}` : path;
}

/** First and last day of the chosen year or month, as stock_cost_list takes them. */
export function costPeriod({ year, month }: Pick<CostFilters, "year" | "month">): { from: string; to: string } | null {
  if (!year) return null;
  const day = (monthIndex: number, date: number) => new Date(Date.UTC(year, monthIndex, date)).toISOString().slice(0, 10);
  return month ? { from: day(month - 1, 1), to: day(month, 0) } : { from: day(0, 1), to: day(11, 31) };
}
const longMonth = thai({ month: "long" });
export const MONTHS = Array.from({ length: 12 }, (_, index) => ({ value: index + 1, label: longMonth.format(new Date(Date.UTC(2026, index, 1))) }));
/** "ธันวาคม 2569" or "ปี 2569"; "" when no year is chosen. */
export const periodText = ({ year, month }: Pick<CostFilters, "year" | "month">) =>
  !year ? "" : month ? `${MONTHS[month - 1].label} ${year + 543}` : `ปี ${year + 543}`;

type Split = { amount_cents: string; unpaid_cents: string; count: number; unpaid_count: number };
/** What a group or sub-type shows: all of it, or only the waiting part when the list is narrowed to that. */
export const shownPart = (item: Split, status: CostFilters["status"]) =>
  status === "unpaid" ? { cents: item.unpaid_cents, count: item.unpaid_count } : { cents: item.amount_cents, count: item.count };

/** Share of a total for a bar, 0 to 100. Negative groups (discounts only) draw nothing. */
export function sharePercent(part: string, total: string) {
  const [a, b] = [Number(part), Number(total)];
  return b > 0 && a > 0 ? Math.min(100, (a / b) * 100) : 0;
}

export const sumCents = (values: string[]) => values.reduce((sum, value) => sum + BigInt(value), BigInt(0)).toString();
