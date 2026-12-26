import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { companyReportSchema, type ReportPeriod } from "@/lib/reports/model";

export const loadCompany = cache(async (supabase: SupabaseClient, period: ReportPeriod) => {
  const { data, error } = await supabase.rpc("company_report", { p_from: period.from, p_to: period.to, p_prev_from: period.prev.from, p_prev_to: period.prev.to });
  if (error) throw new Error("โหลดรายงานไม่ได้ กรุณาลองใหม่");
  return companyReportSchema.parse(data);
});
