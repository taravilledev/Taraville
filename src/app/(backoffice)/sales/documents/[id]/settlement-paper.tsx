import { z } from "zod";
import { formatMoney, overLoanTax } from "@/lib/sales/money";
import { formatDate } from "@/lib/sales/date";
import type { customerSnapshotSchema } from "@/lib/sales/models";
import styles from "./booking-summary-paper.module.css";

const cents = z.string().regex(/^-?\d+$/);
export const settlementPayloadSchema = z.object({
  house_price_cents: cents, house_outstanding_cents: cents, transfer_fee_cents: cents, meter_cents: cents,
  freebies_difference_cents: cents, total_due_cents: cents, note: z.string(),
  // Not on summaries issued before migration 20261227100000; printed only when charged.
  mortgage_fee_cents: cents.nullish(), appraisal_cents: cents.nullish(),
  // Same, from migration 20261228100000.
  over_loan_cents: cents.nullish(), over_loan_tax_cents: cents.nullish(),
  // Summaries issued before migration 20261226100000 do not carry these.
  development: z.string().nullish(), plot: z.string().nullish(), model: z.string().nullish(), contract_number: z.string().nullish(),
});
export type Settlement = z.infer<typeof settlementPayloadSchema>;

const money = (value: string | bigint) => {
  const text = value.toString();
  return `${text.startsWith("-") ? "-" : ""}${formatMoney(text.replace(/^-/, ""))}`;
};

/** Transfer-day summary, in the layout of the company's booking summary form. Each block adds up to its last row. */
export function SettlementPaper({ settlement, customer, number, documentDate }: {
  settlement: Settlement; customer: z.infer<typeof customerSnapshotSchema>; number: string | null; documentDate: string;
}) {
  const price = BigInt(settlement.house_price_cents);
  const difference = BigInt(settlement.freebies_difference_cents);
  const overLoan = settlement.over_loan_cents ?? "0", tax = settlement.over_loan_tax_cents ?? "0";
  const row = (label: string, value: string | bigint) => <tr><th>{label}</th><td>{money(value)} บาท</td></tr>;
  const totalRow = (label: string, value: string) => <tr><th><strong>{label}</strong></th><td><strong>{money(value)} บาท</strong></td></tr>;
  return <article className={styles.paper}>
    <header className={styles.brand}><h1>ธาราวิลล์</h1>{settlement.development && <p>{settlement.development}</p>}</header>
    <p className={styles.meta}>สรุปยอดวันโอน · เลขที่ {number ?? "ยังไม่ออกเลข"} · วันที่ {formatDate(documentDate)}</p>
    <dl className={styles.facts}>
      <div className={styles.wide}><dt>ชื่อลูกค้า</dt><dd>{customer.full_name}</dd></div>
      <div><dt>ชื่อเล่น</dt><dd>{customer.nickname || "-"}</dd></div>
      <div><dt>เบอร์โทร</dt><dd>{customer.phone || "-"}</dd></div>
      <div><dt>ฝ่ายขาย</dt><dd>{customer.salesperson || "-"}</dd></div>
      <div className={styles.wide}><dt>ที่อยู่</dt><dd>{customer.address || "-"}</dd></div>
      <div><dt>โครงการ</dt><dd>{settlement.development || "-"}</dd></div>
      <div><dt>แบบบ้าน</dt><dd>{settlement.model || "-"}</dd></div>
      <div><dt>แปลงที่</dt><dd>{settlement.plot || "-"}</dd></div>
      <div className={styles.wide}><dt>อ้างอิงสัญญา</dt><dd>{settlement.contract_number || "-"}</dd></div>
    </dl>
    <section className={styles.block}><h2>ค่าบ้าน</h2>
      <table className={styles.table}><tbody>
        {difference !== BigInt(0) && <>
          {row("ราคาบ้านก่อนส่วนต่างของแถม", price - difference)}
          {row(difference > BigInt(0) ? "บวก ส่วนต่างของแถม" : "หัก ส่วนต่างของแถม", difference)}
        </>}
        {row("ราคาบ้าน", price)}
        {row("หัก เงินที่ชำระแล้ว", BigInt(settlement.house_outstanding_cents) - price)}
        {totalRow("ค่าบ้านคงเหลือ", settlement.house_outstanding_cents)}
      </tbody></table>
    </section>
    <section className={styles.block}><h2>ยอดชำระวันโอน</h2>
      <table className={styles.table}><tbody>
        {row("ค่าบ้านคงเหลือ", settlement.house_outstanding_cents)}
        {row("ค่าโอนกรรมสิทธิ์", settlement.transfer_fee_cents)}
        {row("ค่ามิเตอร์น้ำและไฟฟ้า", settlement.meter_cents)}
        {settlement.mortgage_fee_cents && settlement.mortgage_fee_cents !== "0" && row("ค่าจดจำนอง", settlement.mortgage_fee_cents)}
        {settlement.appraisal_cents && settlement.appraisal_cents !== "0" && row("ค่าประเมิน", settlement.appraisal_cents)}
        {tax !== "0" && row(tax === overLoanTax(overLoan) ? `ภาษีส่วนต่าง 4.3% (จาก ${money(overLoan)})` : "ภาษีส่วนต่าง", tax)}
        {totalRow("ยอดที่ลูกค้าต้องชำระวันโอน", settlement.total_due_cents)}
      </tbody></table>
    </section>
    {settlement.note && <section className={styles.block}><h2>หมายเหตุ</h2>
      {settlement.note.split("\n").map((line, index) => <p key={index}>{line}</p>)}</section>}
    <div className={styles.signatures}><p>ลงชื่อ ................................ ลูกค้า</p><p>ลงชื่อ ................................ ฝ่ายขาย</p></div>
  </article>;
}
