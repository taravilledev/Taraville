import { Button } from "@/components/ui/button";
import type { PaperSource } from "../../documents/[id]/contract-form-paper";
import type { PrintedContract } from "../../documents/[id]/property-contract";

/** What every contract shares, by the form that keeps it. */
export const sharedNames: Partial<Record<PaperSource, string>> = { text: "ข้อความสัญญา", company: "ข้อมูลบริษัท", project: "ข้อมูลโครงการ" };

/** Says how the last print differs from today's values, and which of the two will be stored (ADR 0101). */
export function PrintedNotice({ printed, onPrint }: { printed: PrintedContract; onPrint?: () => void }) {
  const { at, isStale, changed } = printed;
  const notes = isStale ? [["ข้อมูลของงานขายนี้เปลี่ยนหลังพิมพ์สัญญาครั้งล่าสุด", "ต้องพิมพ์และลงนามใหม่ก่อนบันทึกฉบับที่ลงนาม"]] : [
    ...changed.length ? [[`${changed.map(source => sharedNames[source]).join(" และ")}เปลี่ยนหลังพิมพ์ฉบับนี้`, "หน้านี้แสดงตามที่พิมพ์ และจะบันทึกตามที่พิมพ์ ถ้าต้องการใช้ของใหม่ ให้พิมพ์แล้วลงนามใหม่"]] : [],
    ...at ? [] : [["ฉบับนี้พิมพ์ก่อนที่ระบบจะเริ่มเก็บสัญญาตามที่พิมพ์", "เทียบทุกหน้ากับกระดาษก่อนติ๊ก ถ้าไม่ตรง ให้พิมพ์แล้วลงนามใหม่"]]];
  if (!notes.length) return null;
  return <section role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-warn-line bg-warn-tint p-4">
    <div className="grid min-w-0 flex-[1_1_20rem] gap-2">{notes.map(([title, note]) => <div key={title}><strong>{title}</strong><p className="m-0">{note}</p></div>)}</div>
    {onPrint && <Button type="button" variant="outline" size="auto" onClick={onPrint}>ไปพิมพ์ชุดใหม่</Button>}
  </section>;
}
