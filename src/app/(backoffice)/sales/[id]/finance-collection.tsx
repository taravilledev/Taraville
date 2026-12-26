"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import type { CollectionRow } from "@/lib/sales/finance-collection";
import { formatMoney } from "@/lib/sales/money";
import { formatDate } from "@/lib/sales/date";
import * as styles from "./finance-collection-styles";
import { Status } from "@/components/status";
import { WorkCard, WorkTable } from "@/components/work-card";
import { buttonVariants } from "@/components/ui/button";

const filters = [
  { id: "all", label: "ทั้งหมด" }, { id: "ready", label: "รอออกบิล" }, { id: "payment", label: "รอชำระ / ยืนยัน" },
  { id: "acceptance", label: "รอตรวจรับ" }, { id: "complete", label: "ครบแล้ว" },
] as const;

function RowActions({ row, drawer }: { row: CollectionRow; drawer?: ReactNode }) {
  if (!row.primaryAction && !row.links.length && !row.history.length) return <span className={styles.note}>
    {row.isReference ? "ดูเพื่ออ้างอิง" : row.filter === "complete" ? "ไม่มีงานค้าง" : "ยังดำเนินการไม่ได้ตามสถานะหรือสิทธิ์"}
  </span>;
  return <div className={styles.actions}>
    {drawer ?? (row.primaryAction && <Link className={buttonVariants({ variant: "outline", size: "auto" })} href={row.primaryAction.href} prefetch={false}>{row.primaryAction.label}</Link>)}
    {row.links.map(link => <Link className="py-1 font-semibold text-primary" key={link.href} href={link.href} prefetch={false}>{link.label}</Link>)}
    {row.history.length > 0 && <details className={styles.history}><summary>ประวัติบิล ({row.history.length})</summary>
      <ul>{row.history.map(link => <li key={link.href}><Link href={link.href} prefetch={false}>{link.label}{link.cancelled ? " · ยกเลิกแล้ว" : ""}</Link></li>)}</ul>
    </details>}
  </div>;
}
function RowDates({ row }: { row: CollectionRow }) {
  return <>{row.acceptanceDate && <span>ตรวจรับ {formatDate(row.acceptanceDate)}</span>}
    {row.dueDate && <span>ครบกำหนด {formatDate(row.dueDate)}</span>}
    {!row.acceptanceDate && !row.dueDate && <span>–<span className="sr-only"> ยังไม่มีวันที่</span></span>}</>;
}
function RowStatus({ row }: { row: CollectionRow }) {
  return <Status tone={row.filter === "complete" ? "success" : row.filter ? "waiting" : "inactive"}>{row.status}</Status>;
}

function RowAmount({ row, isClosed }: { row: CollectionRow; isClosed: boolean }) {
  return <>{row.isReference && <small>{isClosed ? "ยอดเดิมก่อนปิดงาน" : "ยอดตามแพ็กเกจ"}</small>}<strong>{formatMoney(row.amountCents)}</strong>
    <small>{row.isReference ? "ข้อมูลอ้างอิง ไม่ใช่ยอดเรียกเก็บปัจจุบัน" : row.outstandingCents === null ? "ยังไม่ระบุยอดคงเหลือ" : row.outstandingCents === "0" || row.outstandingCents === row.amountCents ? null : `คงเหลือ ${formatMoney(row.outstandingCents)}`}</small></>;
}

const groups = [
  { id: "design", anchor: "design-fees", title: "ค่าออกแบบ", empty: "ยังไม่มีแพ็กเกจค่าออกแบบ", tab: "design", open: "ดูแพ็กเกจ" },
  { id: "contract", anchor: "schedule", title: "งวดตามสัญญา", empty: "ตารางงวดจะแสดงหลังลงนามสัญญา", tab: "contract", open: "ดูสัญญา" },
] as const;

/** `drawers` swaps a row's primary link for a drawer trigger (keyed by row id); each drawer is rendered once, so the table is the only layout. `notes` is the line under a group's name. */
export function FinanceCollection({ rows, caseId, notes, isClosed = false, drawers = {} }: {
  rows: CollectionRow[]; caseId: string; notes: Partial<Record<CollectionRow["group"], string>>; isClosed?: boolean; drawers?: Record<string, ReactNode>;
}) {
  const [filter, setFilter] = useState<(typeof filters)[number]["id"]>("all");
  const matches = rows.filter(row => filter === "all" || row.filter === filter);
  // Once the contract has its instalments they are the daily work; before that the design fee is.
  const ordered = rows.some(row => row.group === "contract") ? [...groups].reverse() : groups;
  return <>
    <div className="grid gap-2">
      <div className={styles.filters} role="group" aria-label="กรองสถานะรายการชำระ">{filters.map(item =>
        <button key={item.id} type="button" aria-pressed={filter === item.id} onClick={() => setFilter(item.id)}>
          {item.label} <span>{item.id === "all" ? rows.length : rows.filter(row => row.filter === item.id).length}</span>
        </button>)}</div>
      <p className={filter === "all" ? "sr-only" : styles.note} role="status">แสดง {matches.length} จาก {rows.length} รายการ</p>
    </div>
    {ordered.map(group => {
      const groupRows = matches.filter(row => row.group === group.id);
      return <WorkCard key={group.id} id={group.anchor} title={`${group.title}${isClosed ? " (อ้างอิง)" : ""}`} note={notes[group.id]}
        status={<Link className="ms-auto text-sm text-primary" href={`/sales/${caseId}?tab=${group.tab}`} prefetch={false}>{group.open}</Link>}>
        {!groupRows.length ? <p className={styles.note}>{rows.some(row => row.group === group.id) ? "ไม่มีรายการในสถานะที่เลือก" : isClosed ? "ไม่มีรายการอ้างอิงในหมวดนี้" : group.empty}</p>
          : <WorkTable label={group.title} head={<><th scope="col">รายการ</th><th scope="col" data-amount>ยอด</th><th scope="col">สถานะ</th>
            <th scope="col">{group.id === "design" ? "ครบกำหนด" : "วันสำคัญ"}</th><th scope="col"><span className="sr-only">ดำเนินการ</span></th></>}>
            {groupRows.map(row => <tr key={row.id}>
              <th scope="row"><strong className="font-semibold">{row.label}</strong><small>{row.note}</small></th>
              <td data-amount><RowAmount row={row} isClosed={isClosed} /></td>
              <td><RowStatus row={row} /></td>
              <td className={styles.dates}><RowDates row={row} /></td>
              <td><RowActions row={row} drawer={drawers[row.id]} /></td>
            </tr>)}</WorkTable>}
      </WorkCard>;
    })}
  </>;
}
