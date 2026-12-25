import type { SalesCase } from "@/lib/sales/models";
import { taskHref, taskLabels, type Task, type TaskName } from "@/lib/sales/tasks";
import type { Project } from "@/lib/walkin/models";
import type { MenuItem } from "@/components/menu-popover";

export const cancelProjectOpener = "open-cancel-project";
// Ends the work, so it comes last and in red.
const ending: TaskName = "close";
const order: TaskName[] = ["edit-case", "edit-contact", "assign", "change-unit", "amend", "request-refund", "release", ending];
const labels: Partial<Record<TaskName, string>> = { amend: "แก้ไขสัญญา" };
const notes: Partial<Record<TaskName, string>> = { release: "คืนแปลงที่ยังกันไว้ให้กลับมาเปิดขายได้" };
const endingNotes = {
  TARAVILLE: "แปลงจะว่างให้จองใหม่ได้ทันที เลือกคืนหรือไม่คืนเงินได้", BAAN_KUNAPAP: "หยุดออกงวดใหม่และสรุปยอดตามข้อตกลงปิดงาน",
} as const;

/** The rare actions of a project, for จัดการโครงการ. `project` is the quality-house Project this reader may cancel, null when it could not be read. */
export function manageItems(sale: Pick<SalesCase, "id" | "brand">, tasks: Task[], project?: Project | null): MenuItem[] {
  const items: MenuItem[] = order.flatMap(name => {
    const task = tasks.find(item => item.name === name && !item.row);
    return task ? [{ label: name === ending ? task.label : labels[name] ?? taskLabels[name], note: name === ending ? endingNotes[sale.brand] : notes[name],
      isDanger: name === ending, href: taskHref(sale.id, name) }] : [];
  });
  if (project) items.push({ label: "ยกเลิกโครงการ", isDanger: true, opens: cancelProjectOpener });
  if (project === null) items.push({ label: "ยกเลิกโครงการ", note: "โหลดข้อมูลไม่ได้ ลองรีเฟรชหน้านี้" });
  return items;
}
