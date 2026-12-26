import Image from "next/image";
import type { ReactNode } from "react";
import type { z } from "zod";
import type { agreementPayloadSchema } from "@/lib/sales/agreement-models";
import { asPrinted, type PaperWord } from "./paper-word";
import { firstPageRows, QuotationContent } from "./quotation-content";
import type { QuotationEdit, QuotationField } from "./quotation-edit";
import { documentDate } from "./receipt-paper";
import styles from "./document.module.css";

export function QuotationPages({ payload, date, number, issuerName, edit, word = asPrinted }: {
  payload: z.infer<typeof agreementPayloadSchema>; date: string; number?: string | null; issuerName?: string; edit?: QuotationEdit; word?: PaperWord;
}) {
  const paper = payload.paper;
  const parts = (payload.spec_rows?.length ?? 0) > firstPageRows ? ["first", "continuation", "conditions"] as const : ["first", "conditions"] as const;
  return <div className={styles.quotePages}>{parts.map((part, index) => {
    const place = (name: QuotationField, shown: ReactNode) => !edit ? shown : part === "first" ? edit.place(name) : edit.again(name, shown);
    return <article key={part} className={`${styles.paper} ${styles.quotation} ${styles.quoteSheet} ${edit ? "@container" : ""}`} aria-label={`ใบเสนอราคา หน้า ${index + 1}`}>
      <header className={styles.quoteLetterhead}>
        <Image src="/brand/baan-kunapap-logo.jpg" alt="บ้านคุณภาพ" width={80} height={61} />
        {issuerName && <strong>{word("company", "legal_name", issuerName)}</strong>}
      </header>
      <div className={styles.quoteIdentity}><h2>ใบเสนอราคา{part === "continuation" ? " (ต่อ)" : ""}</h2><p>{number ? `เลขที่ ${number} · ` : ""}วันที่ {place("document_date", documentDate(date))}</p></div>
      <section className={styles.quoteCustomer} aria-label="ข้อมูลลูกค้า">
        <p><strong>ชื่อลูกค้า</strong><span>{place("customer_name", paper?.customer_name || "—")}</span></p>
        <p><strong>ที่อยู่</strong><span>{place("customer_address", paper?.customer_address || "—")}</span></p>
        <p><strong>เบอร์โทร</strong><span>{place("customer_phone", paper?.customer_phone || "—")}</span></p>
        <p><strong>ฝ่ายขาย</strong><span>{place("salesperson", paper?.salesperson || "—")}</span></p>
        {(edit || paper?.site_address) && <p><strong>สถานที่ก่อสร้าง</strong><span>{place("site_address", paper?.site_address || "—")}</span></p>}
      </section>
      <QuotationContent payload={payload} date={date} part={part} edit={edit} word={word} />
      <footer className={styles.quotePageNumber}>หน้า {index + 1} / {parts.length}</footer>
    </article>;
  })}</div>;
}
