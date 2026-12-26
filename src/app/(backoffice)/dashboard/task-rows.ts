import type { StatusTone } from "@/components/status";
import type { DashboardOverviewData } from "@/lib/sales/dashboard-data";
import type { ExecutiveWork } from "@/lib/sales/executive";
import type { salesWorkQueue } from "@/lib/sales/queries";
import { signedMoney } from "@/lib/stock/bill-labels";
import type { BillListItem } from "@/lib/stock/bills";
import type { CostList } from "@/lib/stock/costs";
import { queueQty, type StockQueue } from "@/lib/stock/work-queue";
import type { Enquiry } from "@/lib/walkin/enquiry";
import { daysSince } from "@/lib/walkin/lead-list";

export type TaskKey = "overdue" | "pending" | "unpaid" | "enquiry" | "quotation" | "signature" | "acceptance" | "goods" | "draft";
/** One line of งานที่ต้องตาม: how many wait, and the one that has waited longest. */
export type Task = { key: TaskKey; label: string; count: number; href: string; title?: string; note?: string; age?: { tone: StatusTone; text: string } };

/** `null` = the read failed, `undefined` = this brand has no such work. Either way only its own line is missing. */
export type TaskReads = {
  work: ExecutiveWork[]; overview: DashboardOverviewData; queue: Awaited<ReturnType<typeof salesWorkQueue>>;
  enquiries?: Enquiry[] | null; costs?: CostList | null; bills?: BillListItem[] | null; goods?: StockQueue | null;
};

const baht = (cents: string) => `${signedMoney(cents)} บาท`;
const time = (since: string | null) => since ? Date.parse(since) : Number.MAX_SAFE_INTEGER;

function waited(since: string | null, word = "รอ", tone: StatusTone = "waiting"): Task["age"] {
  if (!since) return undefined;
  const days = daysSince(since);
  return { tone, text: days === 0 ? `${word}ตั้งแต่วันนี้` : `${word} ${days} วัน` };
}

export function taskGroups(brand: string, { work, overview, queue, enquiries, costs, bills, goods }: TaskReads) {
  // The number counts projects, as the list behind the link does.
  function projects(key: "overdue" | "pending" | "quotation" | "signature" | "acceptance", label: string, sinceOf: (id: string) => string | null | undefined): Task {
    const rows = work.filter(row => row[key] > 0).map(row => ({ row, since: sinceOf(row.id) ?? null })).sort((a, b) => time(a.since) - time(b.since));
    const query = new URLSearchParams({ attention: key, ...(brand && { brand }) });
    return { key, label, count: rows.length, href: `/sales?${query}#projects-title`, title: rows[0]?.row.customer, note: rows[0]?.row.code, age: waited(rows[0]?.since ?? null) };
  }
  const late = overview.due.filter(bill => daysSince(bill.due_date) > 0).sort((a, b) => a.due_date.localeCompare(b.due_date))[0];
  const unpaid = costs?.rows.at(-1); // newest first
  const waiting = (enquiries ?? []).filter(item => item.status === "new" && (!brand || item.brand === brand)).sort((a, b) => time(a.submitted_at) - time(b.submitted_at));
  const drafts = (bills ?? []).filter(bill => bill.state === "draft"); // newest first
  const draft = drafts.at(-1);
  const aged = goods?.bills[0]; // oldest first

  const groups: { title: string; tasks: Task[] }[] = [
    { title: "เงิน", tasks: [
      { ...projects("overdue", "บิลเกินกำหนด", () => null),
        ...(late && { title: `${late.customer} ${late.label}`, note: baht(late.outstanding), age: waited(late.due_date, "เลยกำหนด", "fix") }) },
      projects("pending", "เงินรอยืนยัน", id => queue?.find(item => item.case_id === id && item.kind === "payment_pending")?.since),
      { key: "unpaid", label: "ค่าใช้จ่ายรอจ่าย", count: costs?.row_count ?? 0, href: "/costs?status=unpaid",
        title: unpaid?.payee ?? unpaid?.detail ?? "ไม่ระบุผู้รับเงิน", note: unpaid && baht(unpaid.amount_cents), age: waited(unpaid?.cost_date ?? null) },
    ] },
    { title: "งานขาย", tasks: [
      { key: "enquiry", label: "เรื่องจากเว็บไซต์ที่ยังไม่มีคนรับ", count: waiting.length, href: "/walkin/enquiries",
        title: waiting[0]?.full_name, note: waiting[0]?.message, age: waited(waiting[0]?.submitted_at ?? null, "รอ", waiting[0]?.is_stale ? "fix" : "waiting") },
      projects("quotation", "ใบเสนอราคารอลูกค้ายืนยัน", id => overview.stageSince[id]?.quotation),
      projects("signature", "สัญญารอลงนาม", id => overview.stageSince[id]?.signature),
      projects("acceptance", "งวดรอตรวจรับ", id => overview.stageSince[id]?.acceptance),
    ] },
    { title: "ก่อสร้าง", tasks: [
      { key: "goods", label: "ของค้างในคลังเกิน 14 วัน", count: goods?.total_bills ?? 0, href: "/stock/on-hand",
        title: aged?.lines[0]?.product_name, note: aged?.lines[0] && queueQty(aged.lines[0]), age: aged && { tone: "waiting", text: `ค้าง ${aged.days} วัน` } },
      { key: "draft", label: "บิลซื้อที่ยังเป็นร่าง", count: drafts.length, href: "/stock/bills",
        title: draft?.supplier_name ?? "ยังไม่ระบุผู้ขาย", note: draft?.total_cents && baht(draft.total_cents), age: waited(draft?.bill_date ?? null) },
    ] },
  ];
  return groups.map(group => ({ ...group, tasks: group.tasks.filter(task => task.count > 0) })).filter(group => group.tasks.length > 0);
}
