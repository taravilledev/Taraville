import Link from "next/link";
import { ChevronRight, ClipboardCheck, Clock, FileCheck, FilePenLine, HandCoins, Inbox, Package, ReceiptText, ShoppingCart, type LucideIcon } from "lucide-react";
import type { DashboardOverviewData } from "@/lib/sales/dashboard-data";
import { formatDate } from "@/lib/sales/date";
import { brandLabels } from "@/lib/sales/models";
import { relativeDays } from "@/lib/walkin/lead-list";
import { BrandMark, BrandTag } from "@/components/brand-tag";
import { DataRow, DataTable, RowLink } from "@/components/data-table";
import { Status } from "@/components/status";
import { TabCount } from "@/components/tab-links";
import { displayAmount } from "../summary/summary-model";
import type { Task, TaskKey } from "./task-rows";
import * as styles from "./overview-styles";

const icons: Record<TaskKey, LucideIcon> = {
  overdue: Clock, pending: ReceiptText, unpaid: HandCoins, enquiry: Inbox, quotation: FileCheck, signature: FilePenLine, acceptance: ClipboardCheck, goods: Package, draft: ShoppingCart,
};
const calendar = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Bangkok" });
const number = new Intl.NumberFormat("th-TH");
const DAY_MS = 86_400_000;

function dueLabel(date: string, today: string) {
  const days = (Date.parse(date) - Date.parse(today)) / DAY_MS;
  if (days < 0) return `เลยกำหนด ${number.format(-days)} วัน`;
  if (days === 0) return "ครบกำหนดวันนี้";
  return `ครบกำหนดใน ${number.format(days)} วัน`;
}

function TaskRow({ task: { key, label, count, href, title, note, age } }: { task: Task }) {
  const Icon = icons[key];
  return <li><Link href={href} prefetch={false} className={styles.taskRow}>
    <span className="flex min-w-0 items-center gap-3 max-[640px]:col-span-2"><Icon size={18} aria-hidden="true" className="flex-none text-primary" />
      <span className="font-semibold">{label}<TabCount>{count}</TabCount></span></span>
    <span className="min-w-0 max-[640px]:row-start-2 max-[640px]:pl-7.5"><span className="block truncate">{title}</span>{note && <span className="block truncate text-xs text-muted-foreground">{note}</span>}</span>
    <span className="max-[640px]:row-start-2">{age && <Status tone={age.tone}>{age.text}</Status>}</span>
    <ChevronRight size={16} aria-hidden="true" className="text-muted-foreground max-[640px]:col-start-3 max-[640px]:row-start-1" />
  </Link></li>;
}

export function DashboardOverview({ data, groups, brand }: { data: DashboardOverviewData; groups: { title: string; tasks: Task[] }[]; brand: string }) {
  const leadsHref = `/leads?${new URLSearchParams({ closed: "show", ...(brand && { brand }) })}`;
  const today = calendar.format(new Date());
  return <div className={styles.columns}>
    <div className="grid min-w-0 gap-5">
      <section className={styles.column} aria-labelledby="dashboard-tasks">
        <div className={styles.heading}><h2 id="dashboard-tasks">งานที่ต้องตาม</h2>{groups.length > 0 && <p className={styles.meta}>แสดงเรื่องที่รอนานที่สุดของแต่ละอย่าง</p>}</div>
        {groups.length === 0 && <p className={`${styles.card} ${styles.meta} px-4 py-3`}>ไม่มีงานค้างตอนนี้</p>}
        {groups.map(({ title, tasks }) => <div className={styles.card} key={title}>
          <h3 className={styles.groupTitle}>{title}</h3>
          <ul className="m-0 list-none p-0">{tasks.map(task => <TaskRow key={task.key} task={task} />)}</ul>
        </div>)}
      </section>

      <section className={styles.column} aria-labelledby="dashboard-due">
        <div className={styles.heading}><div><h2 id="dashboard-due">บิลที่ต้องตามเก็บ</h2><p className={styles.meta}>เกินกำหนดและครบกำหนดภายใน 7 วัน</p></div>
          <Link className={styles.action} href="/summary" prefetch={false}>สรุปการเงินบ้านคุณภาพ</Link></div>
        {data.due.length > 0 ? <DataTable label="บิลที่ต้องตามเก็บ">
          <thead><tr><th scope="col">โครงการ</th><th scope="col">งวด</th><th scope="col">ครบกำหนด</th><th scope="col" className="text-end!">ค้าง (บาท)</th></tr></thead>
          <tbody>{[...data.due].sort((a, b) => a.due_date.localeCompare(b.due_date)).map(item => <DataRow key={`${item.group}:${item.id}`}>
            <td><RowLink className="font-semibold tabular-nums" href={`/sales/${item.case_id}?tab=money#${item.group === "design" ? "design-fees" : "schedule"}`}>{item.code}</RowLink><span className="block text-xs text-muted-foreground">{item.customer}</span></td>
            <td><span className="block">{item.label}</span><BrandTag brand={item.brand} /></td>
            <td className="whitespace-nowrap"><span className={item.due_date < today ? "font-bold text-danger-ink" : "text-warn-ink"}>{dueLabel(item.due_date, today)}</span><span className="block text-xs text-muted-foreground">{formatDate(item.due_date)}</span></td>
            <td className="ms-auto whitespace-nowrap text-end font-semibold tabular-nums">{displayAmount(item.outstanding)}</td>
          </DataRow>)}</tbody>
        </DataTable> : <p className={styles.meta}>ไม่มีบิลค้างที่ครบกำหนดในช่วงนี้</p>}
        {data.dueCount > data.due.length && <p className={styles.meta}>แสดง {number.format(data.due.length)} จาก {number.format(data.dueCount)} รายการ</p>}
      </section>
    </div>

    <div className="grid min-w-0 gap-5">
      <section className={styles.column} aria-labelledby="dashboard-totals">
        <div className={styles.heading}><h2 id="dashboard-totals">ตัวเลขรวม</h2></div>
        <div className={styles.card}><dl className={styles.totals}>
          {[{ label: "มูลค่าสัญญาที่กำลังดำเนินการ", amount: displayAmount(data.signedTotal), note: `บาท จาก ${number.format(data.signedCount)} สัญญาที่ลงนามแล้ว` },
            { label: "เงินรับจริงสุทธิสะสม", amount: displayAmount(data.received), note: "บาท หักยอดที่จ่ายคืนแล้ว ไม่รวมค่าใช้จ่ายวันโอน" },
            { label: "Lead ทั้งหมด", amount: number.format(data.leadsTotal), note: "ราย" }].map(({ label, amount, note }) => <div key={label}>
            <dt>{label}</dt><dd><strong className="block text-xl font-semibold tabular-nums [overflow-wrap:anywhere]">{amount}</strong><span className="text-xs text-muted-foreground">{note}</span></dd>
          </div>)}
        </dl></div>
      </section>

      <section className={styles.column} aria-labelledby="dashboard-leads">
        <div className={styles.heading}><h2 id="dashboard-leads">Lead ล่าสุด</h2><Link className={styles.action} href={leadsHref} prefetch={false}>ดูทั้งหมด</Link></div>
        {data.leads.length > 0 ? <ul className={`${styles.card} m-0 list-none p-0`}>{data.leads.map(lead => <li className={styles.leadRow} key={lead.id}>
          <span className="grid min-w-0 gap-0.5">
            <Link href={`/leads/${lead.id}`} className="font-semibold text-primary underline underline-offset-4" prefetch={false}>{lead.customer}</Link>
            <span className="text-xs text-muted-foreground">{relativeDays(lead.created_at)}{lead.owner && ` · ${lead.owner}`}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-xs whitespace-nowrap"><BrandMark brand={lead.brand} />{brandLabels[lead.brand]}</span>
        </li>)}</ul> : <p className={styles.meta}>ยังไม่มี Lead</p>}
      </section>
    </div>
  </div>;
}
