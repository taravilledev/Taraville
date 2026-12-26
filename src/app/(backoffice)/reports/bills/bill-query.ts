import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { billReportSchema, findPapers, reportPeriod, type BillReport, type ReportPeriod } from "@/lib/reports/model";
import type { Brand } from "@/lib/walkin/survey-questions";

export type BillQuery = { show: "bills" | "receipts"; brand?: Brand; q: string; period: ReportPeriod; isThisMonth: boolean };
type Raw = Record<string, string | string[] | undefined>;

export function billQuery(raw: Raw, today: string): BillQuery {
  const period = reportPeriod(raw, today);
  return { show: raw.show === "receipts" ? "receipts" : "bills", brand: raw.brand === "TARAVILLE" || raw.brand === "BAAN_KUNAPAP" ? raw.brand : undefined,
    q: typeof raw.q === "string" ? raw.q.trim().slice(0, 150) : "", period, isThisMonth: period.query === reportPeriod({}, today).query };
}

export function billHref(query: BillQuery, patch: Partial<Pick<BillQuery, "show" | "brand" | "q">> = {}, path = "/reports/bills", extra: Record<string, string> = {}) {
  const { show, brand, q } = { ...query, ...patch };
  const params = new URLSearchParams(query.isThisMonth ? "" : query.period.query);
  if (show === "receipts") params.set("show", show);
  if (brand) params.set("brand", brand);
  if (q) params.set("q", q);
  for (const [key, value] of Object.entries(extra)) params.set(key, value);
  return params.size ? `${path}?${params}` : path;
}

// shortcut: every receipt of the period in one answer and on one page, page it when a normal month passes 300.
export const loadBills = cache(async (supabase: SupabaseClient, query: BillQuery): Promise<{ all: BillReport; found: BillReport }> => {
  const { data, error } = await supabase.rpc("sales_bill_report", { p_from: query.period.from, p_to: query.period.to, p_brand: query.brand ?? null });
  if (error) throw new Error("โหลดรายงานไม่ได้ กรุณาลองใหม่");
  const all = billReportSchema.parse(data);
  return { all, found: { bills: findPapers(all.bills, query.q), receipts: findPapers(all.receipts, query.q) } };
});
