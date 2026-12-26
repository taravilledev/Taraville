import type { ReactNode } from "react";
import { formatMoney } from "@/lib/sales/money";
import { formatDate } from "@/lib/sales/date";
import { TaskLink, type SummaryData } from "./task-link";
import { noticeClass } from "@/components/notice";
import { Status } from "@/components/status";
import { WorkActions, WorkCard, WorkFacts } from "@/components/work-card";

/** เปิดโครงการ: who and what the project is about, the house brief, and the building work to accept. */
export function OverviewSection({ data, houseBrief }: { data: SummaryData; houseBrief: ReactNode }) {
  const { sale, work } = data;
  const isTaraville = sale.brand === "TARAVILLE";
  const price = (cents: string | null | undefined) => cents != null ? formatMoney(cents) : "—";
  const day = (value: string | null) => value ? formatDate(value) : "—";
  const facts: [string, ReactNode][] = [
    ["ผู้รับผิดชอบงาน", sale.responsible_name], ["เจ้าของ Lead ปัจจุบัน", sale.lead_owner_name],
    ...(sale.can_finance ? [
      ...(isTaraville ? [["แปลง/บ้าน", sale.unit_label ?? "—"], ["ราคาขาย", price(sale.list_price_cents)], ["ราคาสุทธิ", price(sale.net_price_cents)]] as [string, ReactNode][] : []),
      ["โทรศัพท์ลูกค้า", sale.customer_snapshot?.phone || "—"], ["ที่อยู่ลูกค้า", sale.customer_snapshot?.address || "—"],
    ] as [string, ReactNode][] : []),
    // Readers without the stage tabs see the two days here; everyone else has them on โอนและส่งมอบ too.
    ...(isTaraville && (!sale.can_finance || sale.transfer_date || sale.handover_date)
      ? [["วันโอนกรรมสิทธิ์", day(sale.transfer_date)], ["วันส่งมอบบ้าน", day(sale.handover_date)]] as [string, ReactNode][] : []),
  ];
  return <>
    <WorkCard title={isTaraville ? "ข้อมูลงาน" : "ข้อมูลลูกค้าและโครงการ"}>
      <WorkFacts rows={facts} />
      <WorkActions><TaskLink data={data} name="edit-case" /><TaskLink data={data} name="edit-contact" />{!isTaraville && <TaskLink data={data} name="complete-case" />}
        {/* Its tab, โอนและส่งมอบ, needs the right to see money; the right to record these days does not. */}
        {isTaraville && !sale.can_finance && <TaskLink data={data} name="record-handover" />}</WorkActions>
    </WorkCard>
    {houseBrief}
    {!sale.can_finance && <p className={noticeClass}>คุณดูข้อมูลงานได้ แต่ไม่มีสิทธิ์ดูเอกสารและข้อมูลการเงินของรายการนี้ ให้ผู้บริหารตรวจสอบสิทธิ์หากจำเป็นต้องใช้</p>}
    {work.length > 0 && <WorkCard title="ตรวจรับงานก่อสร้าง"><ul className="m-0 grid list-none divide-y p-0">{work.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1"><strong>งวดที่ {item.position}</strong>{item.progress_percent != null && <span className="text-sm text-muted-foreground">ความคืบหน้า {item.progress_percent}%</span>}
        <Status tone={item.accepted ? "success" : "waiting"}>{item.accepted ? "ตรวจรับแล้ว" : "รอตรวจรับ"}</Status></span>
      <TaskLink data={data} name="acceptance" row={item.id} /></li>)}</ul></WorkCard>}
  </>;
}
