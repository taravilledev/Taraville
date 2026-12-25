import type { ReactNode } from "react";
import { z } from "zod";
import { downInstalments, formatMoney } from "@/lib/sales/money";
import { formatDate } from "@/lib/sales/date";
import type { customerSnapshotSchema } from "@/lib/sales/models";
import { cn } from "@/lib/utils";
import { asPrinted, type PaperWord } from "./paper-word";
import styles from "./booking-summary-paper.module.css";
type CustomerSnapshot = z.infer<typeof customerSnapshotSchema>;

const cents = z.string().nullish();
export const summaryPayloadSchema = z.object({
  development: z.string(), plot: z.string(), total_cents: z.string(), booking_cents: cents,
  contract_cents: cents, down_cents: cents, balance_cents: z.string(), conditions: z.string(), freebies: z.string(),
  details: z.record(z.string(), z.unknown()).default({}),
  list_cents: cents, promotion_cents: cents, discount_cents: cents,
  payment_method: z.enum(["cash", "loan"]).nullish(), summary_number: z.string().nullish(),
  mortgage_cents: cents, booking_date: z.string().nullish(), contract_date: z.string().nullish(), down_date: z.string().nullish(),
  down_count: z.number().int().positive().nullish(),
  house: z.object({ storeys: z.number().nullable(), bedrooms: z.number().nullable(), bathrooms: z.number().nullable(),
    usable_area_m2: z.number().nullable() }).nullish(),
});
export type SummaryPayload = z.infer<typeof summaryPayloadSchema>;

const money = (value: string | null | undefined) => value && value !== "0" ? formatMoney(value).replace(/\.00$/, "") : "-";
const date = (value: string | null | undefined) => value ? formatDate(value) : "-";
const detail = (details: Record<string, unknown>, key: string) => {
  const value = details[key];
  return typeof value === "number" || (typeof value === "string" && value) ? String(value) : "-";
};
// Free-text conditions and freebies print one numbered row per line, like the company form.
const lines = (text: string) => text.split("\n").map(line => line.trim()).filter(Boolean);

/** The places a booking summary is typed in. */
export type SummarySlots = Record<"mortgage" | "payment_method" | "booking" | "booking_date" | "contract" | "contract_date" | "down" | "down_count" | "down_date" | "conditions" | "freebies", ReactNode>;
/** While it is typed on, each label keeps its value beside it and the pairs go one under another on a narrow paper. */
const typedTable = "[&_tr]:grid [&_tr]:grid-cols-[9em_minmax(0,1fr)_7.5em_minmax(0,1fr)] [&_tr]:items-center @max-[38rem]:[&_tr]:grid-cols-[9em_minmax(0,1fr)] [&_[colspan]]:col-[2/-1]";

export function BookingSummaryPaper({ summary, customer, number, documentDate, word = asPrinted, edit }: {
  summary: SummaryPayload; customer: CustomerSnapshot; number: string | null; documentDate: string; word?: PaperWord; edit?: SummarySlots;
}) {
  const house = summary.house;
  const down = summary.down_cents && summary.down_count ? downInstalments(summary.down_cents, summary.down_count) : null;
  const conditions = lines(summary.conditions);
  const freebies = lines(summary.freebies);
  const usableArea = house?.usable_area_m2 != null ? word("plot", "house_model", house.usable_area_m2) : word("sale", "usable_area", detail(summary.details, "usable_area"));
  const amount = (key: "mortgage" | "booking" | "contract", cents: string | null | undefined) => <>{edit?.[key] ?? money(cents)} บาท</>;
  return <article className={cn(styles.paper, edit && "@container")}>
    <header className={styles.brand}><h1>ธาราวิลล์</h1><p>{word("project", "name", summary.development)}</p></header>
    <p className={styles.meta}>สรุปราคาและเงื่อนไขการจอง · เลขที่ {number ?? "ยังไม่ออกเลข"} · วันที่ {formatDate(documentDate)}</p>
    <dl className={styles.facts}>
      <div className={styles.wide}><dt>ชื่อลูกค้า</dt><dd>{word("customer", "full_name", customer.full_name)}</dd></div>
      <div><dt>ชื่อเล่น</dt><dd>{word("customer", "nickname", customer.nickname || "-")}</dd></div>
      <div><dt>เบอร์โทร</dt><dd>{word("customer", "phone", customer.phone || "-")}</dd></div>
      <div className={styles.wide}><dt>ที่อยู่</dt><dd>{word("customer", "address", customer.address || "-")}</dd></div>
      <div className={styles.wide}><dt>ฝ่ายขาย</dt><dd>{word("customer", "salesperson", customer.salesperson || "-")}</dd></div>
      <div><dt>โครงการ</dt><dd>{word("project", "name", summary.development)}</dd></div>
      <div><dt>แบบบ้าน</dt><dd>{word("sale", "model", detail(summary.details, "model"))}</dd></div>
      <div><dt>แปลงที่</dt><dd>{word("unit", "unit", summary.plot)}</dd></div>
    </dl>
    <section className={styles.block}><h2>แบบบ้าน</h2>
      <p>บ้าน {word("plot", "house_model", house?.storeys ?? "-")} ชั้น · ห้องนอน {word("plot", "house_model", house?.bedrooms ?? "-")} · ห้องน้ำ {word("plot", "house_model", house?.bathrooms ?? "-")}</p>
      <p>พื้นที่ใช้สอย {usableArea} ตร.ม. · เนื้อที่ดิน {word("sale", "land_area", detail(summary.details, "land_area"))} ตร.ว.</p>
    </section>
    <section className={styles.block}><h2>ราคาขาย</h2>
      <table className={cn(styles.table, edit && typedTable)}><tbody>
        <tr><th>ราคาขาย</th><td>{word("sale", "list_price", money(summary.list_cents))} บาท</td><th>ราคาโปรโมชั่น</th><td>{word("sale", "promotion_price", money(summary.promotion_cents))} บาท</td></tr>
        <tr><th>ราคาลูกค้า</th><td>{word("sale", "list_price", money(summary.total_cents))} บาท</td><th>ราคายื่นกู้</th><td>{amount("mortgage", summary.mortgage_cents)}</td></tr>
        <tr><th>ส่วนลด</th><td>{word("sale", "discount", money(summary.discount_cents))} บาท</td><th>วิธีชำระ</th><td>{edit?.payment_method ?? (summary.payment_method === "loan" ? "กู้ธนาคาร" : summary.payment_method === "cash" ? "เงินสด" : "-")}</td></tr>
        <tr><th>ทำสัญญาจอง</th><td>{amount("booking", summary.booking_cents)}</td><th>วันนัด</th><td>{edit?.booking_date ?? date(summary.booking_date)}</td></tr>
        <tr><th>ทำสัญญา</th><td>{amount("contract", summary.contract_cents)}</td><th>วันนัด</th><td>{edit?.contract_date ?? date(summary.contract_date)}</td></tr>
        <tr><th>ผ่อนดาวน์</th><td>{edit ? <>{edit.down} บาท แบ่ง {edit.down_count} งวด{down && ` ๆ ละ ${money(down.each)} บาท${down.last !== down.each ? ` (งวดสุดท้าย ${money(down.last)})` : ""}`}</> : down ? `${summary.down_count} งวด ๆ ละ ${money(down.each)} บาท${down.last !== down.each ? ` (งวดสุดท้าย ${money(down.last)})` : ""}` : `${money(summary.down_cents)} บาท`}</td>
          <th>วันนัด</th><td>{edit?.down_date ?? date(summary.down_date)}</td></tr>
        <tr><th>คงเหลือชำระวันโอน</th><td colSpan={3}>{money(summary.balance_cents)} บาท</td></tr>
      </tbody></table>
    </section>
    <section className={styles.block}><h2>เงื่อนไข</h2>
      {edit?.conditions ?? (conditions.length ? <ol>{conditions.map((line, index) => <li key={index}>{line}</li>)}</ol> : <p>-</p>)}
    </section>
    <section className={styles.block}><h2>แถมฟรี</h2>
      {edit?.freebies ?? (freebies.length ? <ol>{freebies.map((line, index) => <li key={index}>{line}</li>)}</ol> : <p>-</p>)}
    </section>
    <div className={styles.signatures}><p>ลงชื่อ ................................ ลูกค้า</p><p>ลงชื่อ ................................ ฝ่ายขาย</p></div>
  </article>;
}
