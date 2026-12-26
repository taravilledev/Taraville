import type { ReactNode } from "react";
import { z } from "zod";
import { formatMoney, overLoanTax } from "@/lib/sales/money";
import { formatDate } from "@/lib/sales/date";
import type { customerSnapshotSchema } from "@/lib/sales/models";
import { cn } from "@/lib/utils";
import { asPrinted, type PaperWord } from "./paper-word";
import styles from "./booking-summary-paper.module.css";

const cents = z.string().regex(/^-?\d+$/);
export const settlementPayloadSchema = z.object({
  house_price_cents: cents, house_outstanding_cents: cents, transfer_fee_cents: cents, meter_cents: cents,
  freebies_difference_cents: cents, total_due_cents: cents, note: z.string(),
  // Not on summaries issued before migration 20261227100000; printed only when charged.
  mortgage_fee_cents: cents.nullish(), appraisal_cents: cents.nullish(),
  // Same, from migration 20270102100000.
  over_loan_cents: cents.nullish(), over_loan_tax_cents: cents.nullish(),
  // Summaries issued before migration 20261226100000 do not carry these.
  development: z.string().nullish(), plot: z.string().nullish(), model: z.string().nullish(), contract_number: z.string().nullish(),
});
export type Settlement = z.infer<typeof settlementPayloadSchema>;

const money = (value: string | bigint) => {
  const text = value.toString();
  return `${text.startsWith("-") ? "-" : ""}${formatMoney(text.replace(/^-/, ""))}`;
};

/** The places a transfer-day summary is typed in. A charge that prints only when it is charged always has its place here. */
export type SettlementSlots = Record<"difference_sign" | "difference" | "transfer_fee" | "meter" | "mortgage_fee" | "appraisal" | "over_loan" | "over_loan_tax" | "note", ReactNode>;
const typedTable = "[&_tr]:grid [&_tr]:grid-cols-[minmax(0,1fr)_12rem] [&_tr]:items-center [&_th]:whitespace-normal! @max-[30rem]:[&_tr]:grid-cols-1";

/** Transfer-day summary, in the layout of the company's booking summary form. Each block adds up to its last row. */
export function SettlementPaper({ settlement, customer, number, documentDate, word = asPrinted, edit }: {
  settlement: Settlement; customer: z.infer<typeof customerSnapshotSchema>; number: string | null; documentDate: string; word?: PaperWord; edit?: SettlementSlots;
}) {
  const price = BigInt(settlement.house_price_cents);
  const difference = BigInt(settlement.freebies_difference_cents);
  const overLoan = settlement.over_loan_cents ?? "0", tax = settlement.over_loan_tax_cents ?? "0";
  const hasDifference = difference !== BigInt(0);
  const line = (label: ReactNode, value: ReactNode) => <tr><th>{label}</th><td>{value} บาท</td></tr>;
  const row = (label: string, value: string | bigint) => line(label, money(value));
  const totalRow = (label: string, value: string) => <tr><th><strong>{label}</strong></th><td><strong>{money(value)} บาท</strong></td></tr>;
  return <article className={cn(styles.paper, edit && "@container")}>
    <header className={styles.brand}><h1>ธาราวิลล์</h1>{settlement.development && <p>{word("project", "name", settlement.development)}</p>}</header>
    <p className={styles.meta}>สรุปยอดวันโอน · เลขที่ {number ?? "ยังไม่ออกเลข"} · วันที่ {formatDate(documentDate)}</p>
    <dl className={styles.facts}>
      <div className={styles.wide}><dt>ชื่อลูกค้า</dt><dd>{word("customer", "full_name", customer.full_name)}</dd></div>
      <div><dt>ชื่อเล่น</dt><dd>{word("customer", "nickname", customer.nickname || "-")}</dd></div>
      <div><dt>เบอร์โทร</dt><dd>{word("customer", "phone", customer.phone || "-")}</dd></div>
      <div><dt>ฝ่ายขาย</dt><dd>{word("customer", "salesperson", customer.salesperson || "-")}</dd></div>
      <div className={styles.wide}><dt>ที่อยู่</dt><dd>{word("customer", "address", customer.address || "-")}</dd></div>
      <div><dt>โครงการ</dt><dd>{word("project", "name", settlement.development || "-")}</dd></div>
      <div><dt>แบบบ้าน</dt><dd>{word("plot", "house_model", settlement.model || "-")}</dd></div>
      <div><dt>แปลงที่</dt><dd>{word("unit", "unit", settlement.plot || "-")}</dd></div>
      <div className={styles.wide}><dt>อ้างอิงสัญญา</dt><dd>{word("deal", "contract_number", settlement.contract_number || "-")}</dd></div>
    </dl>
    <section className={styles.block}><h2>ค่าบ้าน</h2>
      <table className={cn(styles.table, edit && typedTable)}><tbody>
        {(edit || hasDifference) && <>
          {line("ราคาบ้านก่อนส่วนต่างของแถม", word("deal", "price", money(price - difference)))}
          {line(edit ? <>ส่วนต่างของแถม {edit.difference_sign}</> : difference > BigInt(0) ? "บวก ส่วนต่างของแถม" : "หัก ส่วนต่างของแถม", edit?.difference ?? money(difference))}
        </>}
        {row("ราคาบ้าน", price)}
        {line("หัก เงินที่ชำระแล้ว", word("paid", "paid", money(BigInt(settlement.house_outstanding_cents) - price)))}
        {totalRow("ค่าบ้านคงเหลือ", settlement.house_outstanding_cents)}
      </tbody></table>
    </section>
    <section className={styles.block}><h2>ยอดชำระวันโอน</h2>
      <table className={cn(styles.table, edit && typedTable)}><tbody>
        {row("ค่าบ้านคงเหลือ", settlement.house_outstanding_cents)}
        {line("ค่าโอนกรรมสิทธิ์", edit?.transfer_fee ?? money(settlement.transfer_fee_cents))}
        {line("ค่ามิเตอร์น้ำและไฟฟ้า", edit?.meter ?? money(settlement.meter_cents))}
        {edit ? line("ค่าจดจำนอง", edit.mortgage_fee) : settlement.mortgage_fee_cents && settlement.mortgage_fee_cents !== "0" && row("ค่าจดจำนอง", settlement.mortgage_fee_cents)}
        {edit ? line("ค่าประเมิน", edit.appraisal) : settlement.appraisal_cents && settlement.appraisal_cents !== "0" && row("ค่าประเมิน", settlement.appraisal_cents)}
        {edit ? line(edit.over_loan, edit.over_loan_tax) : tax !== "0" && row(tax === overLoanTax(overLoan) ? `ภาษีส่วนต่าง 4.3% (จาก ${money(overLoan)})` : "ภาษีส่วนต่าง", tax)}
        {totalRow("ยอดที่ลูกค้าต้องชำระวันโอน", settlement.total_due_cents)}
      </tbody></table>
    </section>
    {edit ? <section className={styles.block}><h2>หมายเหตุ</h2>{edit.note}</section> : settlement.note && <section className={styles.block}><h2>หมายเหตุ</h2>
      {settlement.note.split("\n").map((line, index) => <p key={index}>{line}</p>)}</section>}
    <div className={styles.signatures}><p>ลงชื่อ ................................ ลูกค้า</p><p>ลงชื่อ ................................ ฝ่ายขาย</p></div>
  </article>;
}
