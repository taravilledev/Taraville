import { z } from "zod";
import type { requireStaff } from "@/lib/supabase/staff";
import { formCardClass, formHintClass } from "@/components/form-card";

// ADR 0010: only these two cases may justify a hold; other close reasons get no label.
// ADR 0077: the review counts from the latest of these; show which one so the executive sees why.
const activityLabel = { project: "เปิดโครงการ", quotation: "ใบเสนอราคา", payment: "รับชำระ" } as const;
const thaiDate = (iso: string) => new Date(iso).toLocaleDateString("th-TH", { timeZone: "Asia/Bangkok" });

const holdHint = (row: { has_active_project: boolean; has_completed_sale: boolean; closed_reason: string | null }) =>
  row.has_active_project ? "มีโครงการ active" : row.has_completed_sale || row.closed_reason === "bought_with_us" ? "ซื้อกับเราแล้ว" : null;

export async function RetentionReview({ session }: { session: Awaited<ReturnType<typeof requireStaff>> }) {
  if (session.staff.role !== "executive") return null;
  const { data, error } = await session.supabase.from("walkin_retention_due")
    .select("id,brand,review_due_at,has_active_project,has_completed_sale,closed_reason,last_activity_at,last_activity_kind").order("review_due_at").order("id").limit(26);
  if (error) throw new Error("โหลดรายการทบทวนไม่ได้ กรุณาลองใหม่");
  const rows = z.array(z.object({ id: z.uuid(), brand: z.enum(["TARAVILLE", "BAAN_KUNAPAP"]), review_due_at: z.string(), has_active_project: z.boolean(), has_completed_sale: z.boolean(), closed_reason: z.string().nullable(),
    last_activity_at: z.string().nullable(), last_activity_kind: z.enum(["project", "quotation", "payment"]).nullable() })).parse(data);
  if (!rows.length) return null;
  return <section className={formCardClass}><details>
    <summary>มี {rows.length > 25 ? "25+" : rows.length} รายการครบกำหนดทบทวน 12 เดือน · ดู</summary>
    <p className={formHintClass}>สำหรับผู้บริหาร · ตรวจเหตุจำเป็นและขออนุมัติวิธีจัดการก่อนลบ ไม่มีการลบอัตโนมัติ</p>
    <ul>{rows.slice(0, 25).map(row => <li key={row.id}><a href={`/leads/${row.id}`}>
      {row.brand === "TARAVILLE" ? "ธาราวิลล์" : "บ้านคุณภาพ"} · ครบกำหนด {thaiDate(row.review_due_at)}
      {holdHint(row) && ` · ${holdHint(row)}`}
      {row.last_activity_at && row.last_activity_kind && ` · งานล่าสุด: ${activityLabel[row.last_activity_kind]} ${thaiDate(row.last_activity_at)}`}
    </a></li>)}</ul>
    {rows.length > 25 && <p className={formHintClass}>แสดง 25 รายการที่เก่าสุด เมื่อจัดการแล้วให้เปิดรายการใหม่เพื่อตรวจส่วนที่เหลือ</p>}
  </details></section>;
}
