import type { ReactNode } from "react";
import { formatMoney } from "@/lib/sales/money";
import { formatDate } from "@/lib/sales/date";
import type { IssuerIdentity } from "@/lib/sales/financial-models";
import type { PaperCustomer } from "@/lib/sales/paper-customer";
import { contractMoneyText } from "./contract-money-text";
import { asPrinted, type PaperWord } from "./paper-word";
import styles from "./receipt-paper.module.css";

type Props = {
  issuer?: IssuerIdentity | null;
  customer: PaperCustomer;
  /** Quality House builds detached houses. Papers issued before ADR 0096 decision 11 have no tick and keep none. */
  isDetachedHouse?: boolean;
  number?: string | null;
  date?: string;
  paidDate?: string;
  method?: "cash" | "transfer" | "cheque";
  payerName?: string;
  receiverName?: string;
  label: string;
  description?: string;
  amountCents: string;
  isInstalment?: boolean;
  isPreview?: boolean;
  notice?: string;
  replacement?: string;
  invoice?: { dueDate?: string; grossCents: string; creditCents?: string; acceptanceDate?: string; isCreditSettled?: boolean };
  children?: ReactNode;
  /** The receiving and invoice forms fill these places on the paper, so a form and its printed paper cannot drift apart. */
  word?: PaperWord;
  edit?: { dueDate?: ReactNode; payment?: ReactNode; item?: ReactNode; amount?: ReactNode };
};

export const methods = [["cash", "เงินสด"], ["transfer", "โอน"], ["cheque", "เช็ค"]] as const;
const detachedHouse = "บ้านเดี่ยว";
const buildingTypes = [detachedHouse, "ทาวน์โฮม", "อาคารพาณิชย์", "อื่น ๆ", "ขาย", "ต่อเติม"];
const dateFormat = new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "numeric", year: "numeric", timeZone: "UTC" });

export function documentDate(value?: string) {
  if (!value) return "—";
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isNaN(date.getTime()) ? formatDate(value) : dateFormat.format(date);
}

export function CheckMark({ label, checked = false }: { label: string; checked?: boolean }) {
  return <span className={styles.choice} data-checked={checked}>
    <span className={styles.checkbox} aria-hidden="true">{checked ? "✓" : ""}</span>{label}
  </span>;
}

export function ReceiptPaper({ issuer, customer, number, date, paidDate, method, payerName, receiverName, label, description,
  amountCents, isInstalment, isDetachedHouse, isPreview, notice, replacement, invoice, children, edit, word = asPrinted }: Props) {
  const amount = formatMoney(amountCents);
  const Heading = isPreview ? "h3" : "h1";
  const title = invoice?.isCreditSettled ? "สรุปชำระด้วยเครดิตเดิม" : invoice ? "ใบแจ้งชำระ" : "ใบเสร็จรับเงิน";
  return <article className={`${styles.receipt} ${edit ? "@container" : ""}`} data-issued={!isPreview} aria-label={edit ? `${title}ที่กำลังกรอก` : isPreview ? invoice ? "ตัวอย่างใบแจ้งชำระ" : "ตัวอย่างใบเสร็จ" : title}>
    {notice && <p className={styles.notice}>{notice}</p>}
    <header className={styles.header}>
      <Heading>{title}</Heading>
      <p className={styles.issuer}>{word("company", "legal_name", issuer?.legal_name || "บ้านคุณภาพ")}</p>
      <p className={styles.contact}>{word("company", "address", [issuer?.address, issuer?.contact, issuer?.tax_id && `เลขประจำตัวผู้เสียภาษี ${issuer.tax_id}`].filter(Boolean).join(" · "))}</p>
    </header>
    <div className={`${styles.details} ${edit ? "@min-[24rem]:@max-[38rem]:grid-cols-2! @min-[24rem]:@max-[38rem]:[&>:first-child]:col-span-full" : ""}`}>
      <dl>
        <div><dt>ชื่อลูกค้า</dt><dd>{word("customer", "full_name", customer.full_name)}</dd></div>
        <div><dt>ที่อยู่</dt><dd>{word("customer", "address", customer.address || "—")}</dd></div>
        <div><dt>โทรศัพท์</dt><dd>{word("customer", "phone", customer.phone || "—")}</dd></div>
        <div><dt>เลขประจำตัวผู้เสียภาษี</dt><dd>{word("customer", "tax_id", customer.tax_id || "—")}</dd></div>
      </dl>
      <div className={styles.property} aria-label="ประเภทงาน">
        {buildingTypes.map(type => <CheckMark key={type} label={type} checked={isDetachedHouse && type === detachedHouse} />)}
      </div>
      <dl>
        <div><dt>เลขที่เอกสาร</dt><dd>{number ?? (isPreview ? "ยังไม่ออกเลข" : "—")}</dd></div>
        <div><dt>วันที่</dt><dd>{documentDate(date ?? paidDate)}</dd></div>
        {invoice && <div><dt>วันครบกำหนด</dt><dd>{edit?.dueDate ?? <strong>{documentDate(invoice.dueDate)}</strong>}</dd></div>}
        <div><dt>แปลงที่</dt><dd>{word("plot", "plot", "—")}</dd></div>
        <div><dt>ฝ่ายขาย</dt><dd>{word("customer", "salesperson", customer.salesperson || "—")}</dd></div>
      </dl>
    </div>
    {invoice ? <div className={styles.payment}>
      {invoice.acceptanceDate && <span>วันที่ตรวจรับจริง · ชำระภายใน 30 วัน ({documentDate(invoice.acceptanceDate)})</span>}
    </div> : edit?.payment ? <div className={styles.payment}>{edit.payment}</div> : <div className={styles.payment} aria-label={method ? `วิธีชำระ ${methods.find(([key]) => key === method)?.[1]}` : "วิธีชำระยังไม่ระบุ"}>
      {methods.map(([key, label]) => <CheckMark key={key} label={label} checked={method === key} />)}
      {payerName && <span>ผู้ชำระ {payerName}</span>}
      {paidDate && date && paidDate !== date && <span>รับเงินจริง {documentDate(paidDate)}</span>}
    </div>}
    {replacement && <p className={styles.replacement}>{replacement}</p>}
    <div className={styles.items}>
      <table>
        <thead><tr><th scope="col">รายการ</th><th scope="col">จำนวน</th><th scope="col">หน่วย</th><th scope="col">รวมเงิน</th></tr></thead>
        <tbody><tr><td>{edit?.item ?? word("deal", "label", description || label)}{description && description !== label && <small>{label}</small>}</td>
          <td>1.00</td><td>{isInstalment ? "งวด" : "รายการ"}</td><td>{edit?.amount ?? word("deal", "amount", invoice ? formatMoney(invoice.grossCents) : amount)}</td></tr>
          {invoice?.creditCents && invoice.creditCents !== "0" && <tr><td colSpan={3}>หักเครดิตจากเงินที่รับไว้</td><td>{word("paid", "paid", formatMoney(invoice.creditCents))}</td></tr>}
        </tbody>
      </table>
    </div>
    <div className={`${styles.totals} ${edit ? "@max-[38rem]:grid-cols-1!" : ""}`}>
      <div className={styles.words}><span>จำนวนเงิน (ตัวหนังสือ)</span><strong>{contractMoneyText(amountCents)}</strong></div>
      <div className={styles.total}><span>{invoice ? "ยอดต้องชำระตามเอกสาร" : isPreview && !edit && !number && !replacement ? "ยอดรับที่รอยืนยัน" : "รวมทั้งสิ้น"}</span><strong>{amount} บาท</strong></div>
    </div>
    <footer className={styles.footer}>
      <div className={styles.signatures}>
        <div><span>ผู้อนุมัติ</span><span className={styles.signatureLine} /></div>
        <div><span>{invoice ? "ผู้ออกเอกสาร" : "ผู้รับเงิน"}</span><span className={styles.signatureLine} />{receiverName && <p>({receiverName})</p>}</div>
      </div>
      {method === "cheque" && <p>กรณีชำระด้วยเช็ค ใบเสร็จสมบูรณ์เมื่อบริษัทเรียกเก็บเงินตามเช็คเรียบร้อยแล้ว</p>}
      {invoice && <p>{invoice.isCreditSettled && !children ? "งวดนี้ชำระครบด้วยเครดิตเงินเดิม ไม่มีการรับเงินใหม่หรือออกใบเสร็จใหม่" : "เอกสารนี้ใช้แจ้งยอดชำระ"}</p>}
    </footer>
    {children}
  </article>;
}
