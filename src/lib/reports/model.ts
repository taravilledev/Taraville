import { z } from "zod";

// The period of the company report (ADR 0098): a month, a quarter, a year or two chosen days, and the period it is compared with.

export const PERIOD_MODES = { month: "เดือน", quarter: "ไตรมาส", year: "ปี", custom: "กำหนดเอง" } as const;
export type PeriodMode = keyof typeof PERIOD_MODES;
export type ReportPeriod = {
  mode: PeriodMode; from: string; to: string; label: string; short: string;
  prev: { from: string; to: string; short: string };
  /** The address of this period, and of the ones before and after it. A period that has not started yet has no link. */
  query: string; back?: string; forward?: string;
  isRunning: boolean;
};

const DAY_MS = 86_400_000;
const STEP = { month: 1, quarter: 3, year: 12 } as const;
const format = (options: Intl.DateTimeFormatOptions) => {
  const formatter = new Intl.DateTimeFormat("th-TH", { timeZone: "UTC", ...options });
  return (day: string) => formatter.format(new Date(`${day}T00:00:00Z`));
};
const longMonth = format({ month: "long", year: "numeric" });
const shortMonth = format({ month: "short", year: "numeric" });
export const reportDay = format({ day: "numeric", month: "short", year: "numeric" });
export const monthName = format({ month: "short" });

const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
const addDays = (day: string, days: number) => iso(Date.parse(day) + days * DAY_MS);
/** Whole days from `from` to `to`: 0 on the same day, negative when `to` is earlier. */
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
export const isDay = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && iso(Date.parse(value)) === value;

/** The month, quarter or year that holds `month` (counted from 0, so -1 is December of the year before). */
function span(mode: keyof typeof STEP, year: number, month: number) {
  const start = new Date(Date.UTC(year, month, 1));
  const first = start.getUTCMonth() - start.getUTCMonth() % STEP[mode];
  const from = iso(Date.UTC(start.getUTCFullYear(), first, 1));
  const to = iso(Date.UTC(start.getUTCFullYear(), first + STEP[mode], 0));
  const thaiYear = start.getUTCFullYear() + 543;
  if (mode === "month") return { from, to, label: longMonth(from), short: shortMonth(from) };
  if (mode === "year") return { from, to, label: `ปี ${thaiYear}`, short: `ปี ${thaiYear}` };
  return { from, to, label: `ไตรมาส ${first / 3 + 1} ปี ${thaiYear}`, short: `ไตรมาส ${first / 3 + 1}/${thaiYear}` };
}

type Raw = Record<string, string | string[] | undefined>;

/** Reads `by`, `at` (YYYY-MM) or `from` and `to`. Anything it cannot read falls back to the current month. */
export function reportPeriod(raw: Raw, today: string): ReportPeriod {
  const { by, at, from, to } = raw;
  if (by === "custom" && isDay(from) && isDay(to)) {
    const [first, last] = from <= to ? [from, to] : [to, from];
    const days = daysBetween(first, last) + 1;
    return { mode: "custom", from: first, to: last, label: first === last ? reportDay(first) : `${reportDay(first)} – ${reportDay(last)}`, short: "ช่วงที่เลือก",
      prev: { from: addDays(first, -days), to: addDays(first, -1), short: `${days.toLocaleString("th-TH")} วันก่อนหน้า` },
      query: String(new URLSearchParams({ by: "custom", from: first, to: last })), isRunning: first <= today && last > today };
  }
  const mode = by === "quarter" || by === "year" ? by : "month";
  const month = typeof at === "string" && /^20\d{2}-(0[1-9]|1[0-2])$/.test(at) ? at : today.slice(0, 7);
  const [year, index] = [Number(month.slice(0, 4)), Number(month.slice(5)) - 1];
  const now = span(mode, year, index), prev = span(mode, year, index - STEP[mode]), next = span(mode, year, index + STEP[mode]);
  const query = (start: string) => String(new URLSearchParams({ by: mode, at: start.slice(0, 7) }));
  return { mode, ...now, prev: { from: prev.from, to: prev.to, short: prev.short }, query: query(now.from), back: query(prev.from),
    forward: next.from <= today ? query(next.from) : undefined, isRunning: now.from <= today && now.to > today };
}

/** "ในธันวาคม 2569"; chosen days start with a digit, so they get a space. */
export const inPeriod = ({ mode, label }: ReportPeriod) => `ใน${mode === "custom" ? " " : ""}${label}`;

/** The address that shows the same days another way: the month, quarter or year the period ends in, or its own two days. */
export function modeQuery(period: ReportPeriod, mode: PeriodMode, today: string) {
  const last = period.to > today && period.from <= today ? today : period.to;
  return String(new URLSearchParams(mode === "custom" ? { by: mode, from: period.from, to: last } : { by: mode, at: last.slice(0, 7) }));
}

// The bills and receipts report (ADR 0098). A bill here is a ใบแจ้งชำระ: an instalment or a design fee. ใบวางบิลงานเพิ่ม (TV-1) is not part of it.

const cents = z.string().regex(/^-?\d+$/);
const paper = z.object({ document_id: z.string(), number: z.string(), case_id: z.string(), code: z.string(), brand: z.enum(["BAAN_KUNAPAP", "TARAVILLE"]), customer: z.string(), label: z.string() });
export const billReportSchema = z.object({
  bills: paper.extend({ issued_on: z.string(), due_date: z.string(), billed_cents: cents, outstanding_cents: cents, waiting_cents: cents }).array(),
  receipts: paper.extend({ paid_date: z.string(), method: z.enum(["cash", "transfer", "cheque"]), amount_cents: cents, bills: z.string().array() }).array(),
});
export type BillReport = z.infer<typeof billReportSchema>;
export type OpenBill = BillReport["bills"][number];
export type PaidReceipt = BillReport["receipts"][number];

export const sumCents = (values: string[]) => values.reduce((sum, value) => sum + BigInt(value), BigInt(0)).toString();
export const owed = (bills: OpenBill[]) => sumCents(bills.map(bill => bill.outstanding_cents));
export const received = (receipts: PaidReceipt[]) => sumCents(receipts.map(receipt => receipt.amount_cents));
/** What came in after the bill was written. */
export const paidPart = (bill: OpenBill) => (BigInt(bill.billed_cents) - BigInt(bill.outstanding_cents)).toString();

export const BILL_GROUPS = { late: "เกินกำหนดแล้ว", soon: "ครบกำหนดใน 7 วัน", later: "ยังไม่ถึงกำหนด" } as const;
export type BillGroup = keyof typeof BILL_GROUPS;
/** The same limits as `company_report` in the database: a bill due today is not late yet. */
export function billGroup(bill: OpenBill, today: string): BillGroup {
  const days = daysBetween(today, bill.due_date);
  return days < 0 ? "late" : days <= 7 ? "soon" : "later";
}
export function dueText(bill: OpenBill, today: string) {
  const days = daysBetween(today, bill.due_date);
  return days < 0 ? `เกิน ${(-days).toLocaleString("th-TH")} วัน` : days === 0 ? "ครบวันนี้" : `อีก ${days.toLocaleString("th-TH")} วัน`;
}

/** Search over the paper number, the project code, the customer and what the money is for. */
export function findPapers<T extends OpenBill | PaidReceipt>(rows: T[], search: string): T[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return rows;
  return rows.filter(row => {
    const text = [row.number, row.code, row.customer, row.label, ...("bills" in row ? row.bills : [])].join(" ").toLowerCase();
    return words.every(word => text.includes(word));
  });
}

// The whole company in one period (`company_report`). The page, the print and the file all read the lines below, so they cannot differ.

const byBrand = z.object({ BAAN_KUNAPAP: z.string(), TARAVILLE: z.string() }).partial();
const site = z.object({ id: z.string(), code: z.string(), site_name: z.string().nullable(), cost_kind: z.enum(["development", "customer_house"]).nullable(), cents });
const costGroups = z.object({ labour: cents, material: cents, other: cents }).partial();
const numbers = z.object({
  refunded_cents: cents, billed: z.object({ count: z.number(), cents }), sales: z.record(z.string(), byBrand), costs: costGroups, sites: site.array(),
  people: z.object({ id: z.string(), name: z.string(), leads: z.number(), opened: z.number(), signed: z.number(), signed_cents: cents, received_cents: cents }).array(),
});
const pile = z.object({ count: z.number(), cents });
export const companyReportSchema = z.object({
  now: numbers, prev: numbers, open: z.object({ late: pile, soon: pile, later: pile }), to_pay: pile,
  months: z.object({ month: z.string(), received_cents: cents, spent_cents: cents }).array(),
});
export type CompanyReport = z.infer<typeof companyReportSchema>;
type Numbers = CompanyReport["now"];
export type Pair = { now: string; prev: string };

const total = (numbers: Numbers, key: string) => sumCents(Object.values(numbers.sales[key] ?? {}));
const both = (report: CompanyReport, read: (numbers: Numbers) => string): Pair => ({ now: read(report.now), prev: read(report.prev) });
const spent = (numbers: Numbers) => sumCents(Object.values(numbers.costs));

/** `left` is money received less refunds and construction costs. It is never called profit: salaries and office costs are not in this system. */
export const moneyLines = (report: CompanyReport) => ({
  received: both(report, numbers => total(numbers, "received_cents")), refunded: both(report, numbers => numbers.refunded_cents), spent: both(report, spent),
  left: both(report, numbers => (BigInt(total(numbers, "received_cents")) - BigInt(numbers.refunded_cents) - BigInt(spent(numbers))).toString()),
});

const SALES = { web: "เรื่องจากเว็บไซต์", leads: "Lead ใหม่", opened: "เปิดโครงการ", signed: "เซ็นสัญญา", signed_cents: "มูลค่าสัญญาที่เซ็น", handover: "ส่งมอบบ้าน", closed: "ปิดโครงการแล้ว", cancelled: "ยกเลิก" };
export const salesLines = (report: CompanyReport) => Object.entries(SALES).map(([key, label]) => ({
  key, label, isMoney: key === "signed_cents", bkp: report.now.sales[key]?.BAAN_KUNAPAP ?? "0", trv: report.now.sales[key]?.TARAVILLE ?? "0", ...both(report, numbers => total(numbers, key)),
}));

export const receiptLines = (report: CompanyReport) => (["BAAN_KUNAPAP", "TARAVILLE"] as const).map(brand => ({
  brand, count: Number(report.now.sales.receipts?.[brand] ?? 0), cents: report.now.sales.received_cents?.[brand] ?? "0",
}));

export const costLines = (report: CompanyReport) => (["labour", "material", "other"] as const).map(group => ({ group, ...both(report, numbers => numbers.costs[group] ?? "0") }));

/** Every site with a cost in either period, the largest first. */
export function siteLines(report: CompanyReport) {
  const lines = new Map([...report.prev.sites, ...report.now.sites].map(row => [row.id, { ...row, now: "0", prev: "0" }]));
  for (const when of ["now", "prev"] as const) for (const row of report[when].sites) lines.get(row.id)![when] = row.cents;
  const order = (a: string, b: string) => BigInt(a) === BigInt(b) ? 0 : BigInt(a) < BigInt(b) ? 1 : -1;
  return [...lines.values()].sort((a, b) => order(a.now, b.now) || order(a.prev, b.prev));
}

/** Round steps in baht for the axis of the chart, about four of them, from zero to just above the largest month. */
export function chartTicks(months: CompanyReport["months"]) {
  const max = Math.max(0, ...months.flatMap(month => [Number(month.received_cents), Number(month.spent_cents)])) / 100;
  if (max === 0) return [];
  const power = 10 ** Math.floor(Math.log10(max / 4));
  const step = [1, 2, 2.5, 5, 10].find(size => size * power >= max / 4)! * power;
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, index) => index * step);
}
