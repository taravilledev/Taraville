import { transferDayLabel } from "@/lib/sales/transfer-day";
import type { ReactNode } from "react";
import { propertyTypeOf, propertyTypes } from "@/lib/sales/house-type";
import { formatMoney } from "@/lib/sales/money";
import type { IssuerIdentity } from "@/lib/sales/financial-models";
import { contractMoneyText } from "./contract-money-text";
import { CheckMark, documentDate, methods } from "./receipt-paper";
import { asPrinted, type PaperWord } from "./paper-word";
import styles from "./receipt-paper.module.css";

type Props = {
  issuer?: IssuerIdentity | null;
  customer: { full_name: string; address?: string; phone?: string };
  plot?: string | null;
  houseName?: string | null;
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
  invoice?: { dueDate?: string; grossCents: string; creditCents?: string; receivedCents?: string; isCreditSettled?: boolean };
  /** One row per item the paper covers, instead of one row for the whole amount. */
  lines?: { label: string; amount_cents: string }[] | null;
  children?: ReactNode;
  /** The receiving and invoice forms fill these places on the paper, so a form and its printed paper cannot drift apart. */
  word?: PaperWord;
  edit?: { dueDate?: ReactNode; payment?: ReactNode; item?: ReactNode; amount?: ReactNode; total?: ReactNode };
};

/** The owner's Taraville receipt form; an invoice prints on the same form. */
export function TaravilleReceiptPaper({ issuer, customer, plot, houseName, number, date, paidDate, method, payerName, receiverName, label, description,
  amountCents, isInstalment, isPreview, notice, replacement, invoice, lines, children, edit, word = asPrinted }: Props) {
  const amount = formatMoney(amountCents);
  const itemAmount = invoice ? formatMoney(invoice.grossCents) : amount;
  const title = invoice?.isCreditSettled ? "สรุปชำระด้วยเครดิตเดิม" : invoice ? "ใบแจ้งชำระ" : "ใบเสร็จรับเงิน";
  const items = lines?.length ? lines : null;
  const deductions = [["หักเครดิตจากเงินที่รับไว้", invoice?.creditCents], ["หักเงินที่ชำระแล้ว", invoice?.receivedCents]].filter(([, cents]) => cents && cents !== "0");
  const houseType = propertyTypeOf(houseName);
  const Heading = isPreview ? "h3" : "h1";
  return <article className={`${styles.receipt} ${styles.taraville} ${edit ? "@container" : ""}`} data-issued={!isPreview} aria-label={edit ? `${title}ที่กำลังกรอก` : isPreview ? invoice ? "ตัวอย่างใบแจ้งชำระ" : "ตัวอย่างใบเสร็จ" : title}>
    {notice && <p className={styles.notice}>{notice}</p>}
    <header className={styles.header}>
      <Heading>{title}</Heading>
      <p className={styles.issuer}>{word("company", "legal_name", issuer?.legal_name || "ธาราวิลล์")}</p>
      <p className={styles.contact}>{word("company", "address", [issuer?.address, issuer?.contact, issuer?.tax_id && `เลขประจำตัวผู้เสียภาษีอากร ${issuer.tax_id}`].filter(Boolean).join(" "))}</p>
    </header>
    <div className={`${styles.details} ${edit ? "@min-[24rem]:@max-[38rem]:grid-cols-2! @min-[24rem]:@max-[38rem]:[&>:last-child]:col-span-full" : ""}`}>
      <dl>
        <div><dt>ชื่อ</dt><dd>{word("customer", "full_name", customer.full_name)}</dd></div>
        <div><dt>ที่อยู่</dt><dd>{word("customer", "address", customer.address || "—")}</dd></div>
        <div><dt>โทรศัพท์</dt><dd>{word("customer", "phone", customer.phone || "—")}</dd></div>
      </dl>
      <div>
        <dl><div><dt>แปลงที่</dt><dd>{word("unit", "unit", <strong>{plot || "—"}</strong>)}</dd></div></dl>
        <div className={styles.property} aria-label="ประเภททรัพย์สิน">
          {propertyTypes.map(type => <CheckMark key={type} label={type} checked={type === houseType} />)}
        </div>
      </div>
      <dl>
        <div><dt>เลขที่เอกสาร</dt><dd>{number ?? (isPreview ? "ยังไม่ออกเลข" : "—")}</dd></div>
        <div><dt>วันที่</dt><dd>{documentDate(date ?? paidDate)}</dd></div>
        {invoice && <div><dt>วันครบกำหนด</dt><dd>{edit?.dueDate ?? <strong>{documentDate(invoice.dueDate)}</strong>}</dd></div>}
      </dl>
    </div>
    {edit?.payment ? <div className={styles.payment}>{edit.payment}</div> : !invoice && <div className={styles.payment} aria-label={method ? `วิธีชำระ ${methods.find(([key]) => key === method)?.[1]}` : "วิธีชำระยังไม่ระบุ"}>
      {methods.map(([key, name]) => <CheckMark key={key} label={name} checked={method === key} />)}
      {payerName && payerName !== customer.full_name && <span>ผู้ชำระ {payerName}</span>}
      {paidDate && date && paidDate !== date && <span>รับเงินจริง {documentDate(paidDate)}</span>}
    </div>}
    {replacement && <p className={styles.replacement}>{replacement}</p>}
    <div className={styles.items}>
      <table>
        <thead><tr><th scope="col">ลำดับ</th><th scope="col">รายการ</th><th scope="col">หน่วยละ</th><th scope="col">จำนวน</th><th scope="col">หน่วย</th><th scope="col">รวมเงิน</th></tr></thead>
        <tbody>{items?.map((item, index) => <tr key={item.label}><td>{index + 1}</td><td>{word("deal", "label", item.label)}{index === 0 && description && description !== label && description !== transferDayLabel && <small>{description}</small>}</td>
          <td>{formatMoney(item.amount_cents)}</td><td>1.00</td><td>รายการ</td><td>{word("deal", "amount", formatMoney(item.amount_cents))}</td></tr>) ?? <tr><td>1</td><td>{edit?.item ?? word("deal", "label", description || label)}{description && description !== label && <small>{label}</small>}</td>
          <td>{itemAmount}</td><td>1.00</td><td>{isInstalment ? "งวด" : "รายการ"}</td><td>{edit?.amount ?? word("deal", "amount", itemAmount)}</td></tr>}
          {deductions.map(([name, cents], index) => <tr key={name}><td>{(items?.length ?? 1) + index + 1}</td><td>{name}</td><td /><td /><td /><td>{word("paid", "paid", `-${formatMoney(cents!)}`)}</td></tr>)}
        </tbody>
      </table>
    </div>
    <div className={styles.totals}>
      <div className={styles.words}><strong>( {contractMoneyText(amountCents)} )</strong></div>
      <div className={styles.total}><span>{invoice ? "ยอดต้องชำระ" : isPreview && !edit && !number && !replacement ? "ยอดรับที่รอยืนยัน" : "รวมทั้งสิ้น"} (บาท)</span>{edit?.total ?? <strong>{amount}</strong>}</div>
    </div>
    <footer className={styles.footer}>
      <div className={styles.signatures}>
        <div><span>ผู้อนุมัติ</span><span className={styles.signatureLine} /><p>( ........................................ )</p></div>
        <div><span>{invoice ? "ผู้ออกเอกสาร" : "ผู้รับเงิน"}</span><span className={styles.signatureLine} /><p>( {receiverName || "........................................"} )</p></div>
      </div>
      {invoice ? <p>{invoice.isCreditSettled && !children ? "งวดนี้ชำระครบด้วยเครดิตเงินเดิม ไม่มีการรับเงินใหม่หรือออกใบเสร็จใหม่" : "เอกสารนี้ใช้แจ้งยอดชำระ ไม่ใช่ใบเสร็จรับเงิน"}</p>
        : <p>**ใบเสร็จนี้จะสมบูรณ์ต่อเมื่อบริษัทฯ ได้เรียกเก็บเงินตามเช็คได้เรียบร้อยแล้ว และมีลายเซ็นผู้รับเงินและผู้ได้รับมอบอำนาจของบริษัทเท่านั้น**</p>}
    </footer>
    {children}
  </article>;
}
