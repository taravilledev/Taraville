import type { ReactNode } from "react";
import type { z } from "zod";
import type { agreementPayloadSchema } from "@/lib/sales/agreement-models";
import { freeDesignText } from "@/lib/sales/design-fees";
import { formatMoney } from "@/lib/sales/money";
import { asPrinted, type PaperWord } from "./paper-word";
import type { QuotationEdit, QuotationField } from "./quotation-edit";
import { documentDate } from "./receipt-paper";
import styles from "./document.module.css";

/** Rows of materials the first page holds; the rest go on a page of their own. */
export const firstPageRows = 8;
/** A narrow screen shows a row being typed as one block, because three columns would leave no room to type. */
const stackedRows = "@max-[34rem]:[&_:is(tbody,tr,th,td)]:block! @max-[34rem]:[&_:is(th,td)]:w-full! @max-[34rem]:[&_thead]:hidden!";

export function QuotationContent({ payload, date, part = "all", edit, word = asPrinted }: {
  payload: z.infer<typeof agreementPayloadSchema>; date: string; part?: "all" | "first" | "continuation" | "conditions"; edit?: QuotationEdit; word?: PaperWord;
}) {
  const { house, paper } = payload;
  const displayDate = documentDate(date);
  const first = part === "continuation" ? firstPageRows : 0, specs = payload.spec_rows ?? [];
  const rows = part === "first" ? specs.slice(0, firstPageRows) : specs.slice(first);
  const showHouse = part === "all" || part === "first";
  const showConditions = part === "all" || part === "conditions";
  const isLastTable = part !== "first" || specs.length <= firstPageRows;
  const place = (name: QuotationField, shown: ReactNode, at?: number) => edit ? edit.place(name, at) : shown;
  const again = (name: QuotationField, shown: ReactNode) => edit ? edit.again(name, shown) : shown;
  return <>
    {showHouse && <section className={styles.quoteHouse} aria-label="บ้านและราคาที่เสนอ">
      <p><strong>ประเภทงาน</strong> {place("work_type", paper?.work_type || "—")} · <strong>แบบบ้าน</strong> {place("model", house?.model || String(payload.details?.model ?? "—"))}</p>
      {house && <p>{place("stories", house.stories)} ชั้น · {place("bedrooms", house.bedrooms)} ห้องนอน · {place("kitchens", house.kitchens)} ห้องครัว · {place("bathrooms", house.bathrooms)} ห้องน้ำ</p>}
      {house && <p><strong>พื้นที่ใช้สอย</strong> {place("usable_area", house.usable_area)} ตร.ม.</p>}
      <p className={styles.quoteTotal}>{place("price", payload.price_set === false ? "ประมาณราคา · ยังไม่ระบุราคา" : `${payload.design_fee_separate ? "ราคาก่อสร้าง" : "ราคารวม"} ${formatMoney(payload.total_cents ?? "0")} บาท`)}</p>
      {payload.design_fee_separate && <p>{word("deal", "design_fee", payload.design_fee_free ? freeDesignText : "ค่าออกแบบเรียกเก็บแยก")}</p>}
    </section>}
    {part !== "conditions" && <><table className={`${styles.table} ${styles.quoteSpecs} ${edit ? stackedRows : ""}`}><caption>รายละเอียดวัสดุและขอบเขตงาน{part === "continuation" ? " (ต่อ)" : ""}</caption>
      <thead><tr><th scope="col">รายการ</th><th scope="col">ประมาณราคา{showHouse && <span className={styles.tablePrice}>{payload.price_set === false ? "ยังไม่ระบุราคา" : `${formatMoney(payload.total_cents ?? "0")} บาท`}</span>}</th><th scope="col">หมายเหตุ</th></tr></thead>
      <tbody>{rows.map((row, index) => <tr key={index}><th scope="row">{place("item", row.item, first + index)}</th><td className={styles.content}>{place("detail", row.detail || "—", first + index)}</td><td className={styles.content}>{place("note", row.note || "—", first + index)}</td></tr>)}</tbody>
    </table>{isLastTable && edit?.add("specs")}</>}
    {showConditions && (edit || payload.description) && <section className={styles.quoteTextSection} aria-label="รายละเอียดขอบเขตงานเพิ่มเติม"><h3>รายละเอียดขอบเขตงานเพิ่มเติม</h3><p className={styles.content}>{place("description", payload.description)}</p></section>}
    {showConditions && (edit || !!payload.exclusions?.length) && <section className={`${styles.quoteTextSection} ${styles.quoteConditions}`} aria-label="เงื่อนไขเพิ่มเติม"><h3>เงื่อนไขเพิ่มเติม</h3><ol>{payload.exclusions?.map((item, index) => <li key={index}>{place("exclusion", item, index)}</li>)}</ol>{edit?.add("exclusions")}</section>}
    {showConditions && (edit || paper?.footnote) && <section className={`${styles.quoteTextSection} ${styles.quoteFootnote}`} aria-label="หมายเหตุท้ายใบเสนอราคา"><h3>หมายเหตุ</h3><p className={styles.content}>{place("footnote", paper?.footnote)}</p></section>}
    {showConditions && paper && <div className={styles.signatures}>
      <div><p>ลงชื่อ ________________________</p><p>{place("manager", paper.manager || "(                              )")}</p><p>ผู้จัดการ</p><p>วันที่ {again("document_date", displayDate)}</p></div>
      <div><p>ลงชื่อ ________________________</p><p>{again("salesperson", paper.salesperson || "(                              )")}</p><p>ผู้เสนอราคา</p><p>วันที่ {again("document_date", displayDate)}</p></div>
    </div>}
  </>;
}
