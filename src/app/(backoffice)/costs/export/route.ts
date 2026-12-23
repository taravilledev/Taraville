import { requireStockStaff } from "@/lib/supabase/staff";
import { stockAccess } from "@/lib/stock/access";
import { costList } from "@/lib/stock/costs";
import { parseCostFilters } from "@/lib/stock/cost-view";
import { bangkokToday } from "@/lib/stock/payment-input";
import { costCsv, OUTPUT_LIMIT } from "../cost-output";

const error = (body: string, status: number) => new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

export async function GET(request: Request) {
  const { supabase } = await requireStockStaff();
  const access = await stockAccess(supabase);
  if (!access?.view || !access.cost_view) return error("ไม่มีสิทธิ์ส่งออกค่าใช้จ่ายก่อสร้าง", 403);
  const list = await costList(supabase, { ...parseCostFilters(Object.fromEntries(new URL(request.url).searchParams)), payee: undefined }, OUTPUT_LIMIT, true);
  if (!list) return error("ไม่พบโครงการที่เลือก", 404);
  // A file that silently misses rows would be added up and trusted, so refuse instead.
  if (list.row_count > OUTPUT_LIMIT) return error(`มี ${list.row_count} รายการ ส่งออกได้ครั้งละ ${OUTPUT_LIMIT} กรุณาเลือกปี โครงการ หรือกลุ่มก่อน`, 413);
  return new Response(costCsv(list), { headers: {
    "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "private, no-store", "Content-Disposition": `attachment; filename="construction-costs-${bangkokToday()}.csv"`,
  } });
}
