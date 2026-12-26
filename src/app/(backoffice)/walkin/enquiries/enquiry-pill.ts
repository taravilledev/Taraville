import type { StatusTone } from "@/components/status";
import type { Enquiry } from "@/lib/walkin/enquiry";

/** The one pill a row and its card show; `days` is how long the person has been waiting. */
export function enquiryPill(enquiry: Pick<Enquiry, "status" | "is_stale" | "handler_name">, days: number): { tone: StatusTone; text: string } {
  if (enquiry.status === "converted") return { tone: "success", text: "สร้างเป็น Lead แล้ว" };
  if (enquiry.status === "duplicate") return { tone: "inactive", text: "ปิดเป็นเรื่องซ้ำ" };
  if (enquiry.status === "claimed") return { tone: "inactive", text: `${enquiry.handler_name} รับแล้ว` };
  if (enquiry.is_stale) return { tone: "fix", text: `รอ ${days} วัน` };
  return { tone: "progress", text: days === 0 ? "ใหม่วันนี้" : days === 1 ? "ใหม่ เมื่อวาน" : `รอ ${days} วัน` };
}
