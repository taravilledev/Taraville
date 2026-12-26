import type { ReactNode } from "react";
import { scheduleChange, type Adjustment } from "@/lib/sales/adjustment-draft";
import { formatDate } from "@/lib/sales/date";
import type { IssuerIdentity } from "@/lib/sales/financial-models";
import { formatMoney } from "@/lib/sales/money";
import { cn } from "@/lib/utils";
import styles from "./document.module.css";

export type PaperHead = {
  issuer: IssuerIdentity; title: string; number?: string | null; date: string;
  customer: { full_name: string; address?: string; phone?: string };
  /** Shown inside a page that has its own headings. */
  isPreview?: boolean;
};

/** The plain paper: company, title and customer, then the text. Amendments, closing agreements, refunds and older contracts print on it. */
export function PlainPaper({ issuer, title, number, date, customer, isPreview, className, logo, addressLabel = "ที่อยู่", more, children }: PaperHead & {
  className?: string; logo?: ReactNode; addressLabel?: string; more?: ReactNode; children: ReactNode;
}) {
  const Company = isPreview ? "h3" : "h1", Title = isPreview ? "h4" : "h2";
  return <article className={className ? `${styles.paper} ${className}` : styles.paper} aria-label={isPreview ? `ตัวอย่าง${title}` : undefined}>
    {logo}
    <div className={styles.header}><div><Company>{issuer.legal_name}</Company><p>{issuer.address}</p>{issuer.tax_id && <p>เลขประจำตัวผู้เสียภาษี {issuer.tax_id}</p>}<p>{issuer.contact}</p></div>
      <div><Title>{title}</Title><p>เลขที่ {number ?? "ยังไม่ออกเลข"}</p><p>วันที่ {formatDate(date)}</p></div></div>
    <section className={styles.customer}><p><strong>ลูกค้า</strong> {customer.full_name}</p><p><strong>{addressLabel}</strong> {customer.address || "—"}</p>
      <p><strong>โทรศัพท์</strong> {customer.phone || "—"}</p>
      {more}</section>
    {children}
  </article>;
}

export const adjustmentTitle = (kind: "amendment" | "closeout", brand: "BAAN_KUNAPAP" | "TARAVILLE") =>
  kind === "amendment" ? "ข้อตกลงแก้ไขสัญญา" : brand === "TARAVILLE" ? "เอกสารยกเลิกการจอง" : "ข้อตกลงปิดงาน";

const signed = (cents: string) => cents === "0" ? "เท่าเดิม" : `${cents.startsWith("-") ? "−" : "+"}${formatMoney(cents.replace("-", ""))}`;

function ScheduleChange(adjustment: Adjustment) {
  const { rows, before, after } = scheduleChange(adjustment);
  const change = after && (BigInt(after) - BigInt(before)).toString();
  return <table className={cn(styles.table, "mt-4 tabular-nums [&_td:not(:first-child)]:text-right! [&_th:last-child]:w-auto! [&_td:last-child]:w-auto! [&_th:not(:first-child)]:text-right!")}>
    <caption className="pb-2 text-left font-semibold">ยอดแต่ละงวด เดิมและใหม่ (บาท)</caption>
    <thead><tr><th scope="col">งวด</th><th scope="col">ยอดเดิม</th><th scope="col">ยอดใหม่</th><th scope="col">เพิ่ม / ลด</th></tr></thead>
    <tbody>{rows.map(({ id, label, gross_cents, credit_cents, next, change: rowChange }) => <tr key={id}>
      <td>{label}{next && next.credit_cents !== credit_cents && <small className="block">เครดิตที่ใช้ เดิม {formatMoney(credit_cents)} ใหม่ {formatMoney(next.credit_cents)}</small>}</td>
      <td>{formatMoney(gross_cents)}</td><td>{next ? formatMoney(next.gross_cents) : "—"}</td><td>{rowChange ? signed(rowChange) : "—"}</td></tr>)}</tbody>
    <tfoot><tr><th scope="row">รวม</th><td>{formatMoney(before)}</td><td>{after ? formatMoney(after) : "—"}</td><td>{change ? signed(change) : "—"}</td></tr></tfoot>
  </table>;
}

/** An amendment or a closing agreement, saved or about to be. */
export function AdjustmentPaper({ adjustment, ...head }: PaperHead & { adjustment: Adjustment }) {
  const text = cn(styles.content, head.isPreview && "text-primary"); // the words being typed beside it
  return <PlainPaper {...head}>
    {adjustment.contract_number && <p>อ้างอิงสัญญา {adjustment.contract_number} · โครงการ {adjustment.development} · แปลงใหม่ {adjustment.plot}</p>}
    <p className={text}>{adjustment.reason}</p><p className={text}>{adjustment.agreement_text}</p>
    {adjustment.prints_schedule && <ScheduleChange {...adjustment} />}
    {adjustment.total_cents && <p>ยอดสัญญาหลังแก้ไข {formatMoney(adjustment.total_cents)} บาท</p>}
    {adjustment.retained_cents && <p>ยอดตามข้อตกลงปิดงาน {formatMoney(adjustment.retained_cents)} บาท</p>}
    {adjustment.received_cents && <p>รับสุทธิ ณ วันปิดงาน {formatMoney(adjustment.received_cents)} บาท</p>}
    {adjustment.remaining_cents && <p>ยอดคงต้องรับ ณ วันปิดงาน {formatMoney(adjustment.remaining_cents)} บาท</p>}
    {adjustment.refund_due_cents && <p>ยอดคงต้องคืน ณ วันปิดงาน {formatMoney(adjustment.refund_due_cents)} บาท</p>}
  </PlainPaper>;
}
