import type { ReactNode } from "react";
import Image from "next/image";
import { bankKey, billingNotePayloadSchema, knownBanks, type PaymentAccount } from "@/lib/sales/billing-note";
import { formatLongDate } from "@/lib/sales/date";
import type { IssuerIdentity, SavedDocument } from "@/lib/sales/financial-models";
import { formatMoney } from "@/lib/sales/money";
import type { PaperCustomer } from "@/lib/sales/paper-customer";
import styles from "./billing-note-paper.module.css";
import { contractMoneyText } from "./contract-money-text";
import { asPrinted, type PaperWord } from "./paper-word";

export type NotePlace = "sequence" | "category" | "instalment_from" | "instalment_to" | "payment_condition" | "seller_name" | "seller_phone" | "payment_contact";
export type NoteItemPlace = "title" | "detail" | "amount" | "remark";
/** The places the issuing form fills, put where the printed paper has its values, so the two cannot drift apart. */
export type BillingNoteEdit = { place: (name: NotePlace) => ReactNode; itemPlace: (name: NoteItemPlace, at: number) => ReactNode; remove: (at: number) => ReactNode; add: ReactNode };
type Note = { category: string; instalment_from: number | null; instalment_to: number | null; payment_condition: string; seller_name: string; seller_phone: string;
  items: { title: string; detail: string; amount_cents: string; remark: string }[] };
type Props = { issuer?: IssuerIdentity | null; customer: PaperCustomer; number: ReactNode; date: string; note: Note; totalCents: string; billerName: string;
  isPreview?: boolean; word?: PaperWord; edit?: BillingNoteEdit };

/** Each line of the detail starts with a dash, once. */
const dashed = (detail: string) => detail.split("\n").filter(line => line.trim()).map(line => `- ${line.trim().replace(/^-\s*/, "")}`).join("\n");

/** A phone number is not broken at its hyphens when the line is full. */
const keepPhones = (text: string) => text.split(/(\d+(?:-\d+)+)/).map((part, index) => index % 2 ? <span key={index} className={styles.phone}>{part}</span> : part);

/** ใบวางบิลงานเพิ่ม (TV-1), in the order of the company's own form. */
export function BillingNotePaper({ issuer, customer, number, date, note, totalCents, billerName, isPreview, word = asPrinted, edit }: Props) {
  const Heading = isPreview ? "h3" : "h1";
  const company = issuer?.legal_name || "บ้านคุณภาพ", total = formatMoney(totalCents);
  const shown = (name: NotePlace, value: ReactNode) => edit?.place(name) ?? (value || "—");
  return <article className={styles.note} data-editing={!!edit || undefined} aria-label={edit ? "ใบวางบิลที่กำลังกรอก" : "ใบวางบิล"}><div className={styles.sheet}>
    <header className={styles.header}>
      <Image src="/brand/baan-kunapap-logo.jpg" alt="บ้านคุณภาพ" width={100} height={76} />
      <div className={styles.company}>
        <strong>{word("company", "legal_name", company)}</strong>
        <p>{word("company", "address", issuer?.address || "—")}</p>
        <p>เลขประจำตัวผู้เสียภาษี {word("company", "tax_id", issuer?.tax_id || "—")} · โทร. {word("company", "contact", issuer?.contact || "—")}</p>
      </div>
      <div className={styles.title}><Heading>ใบวางบิล</Heading><span lang="en">Billing Note</span></div>
    </header>
    <div className={styles.parties}>
      <dl>
        <div><dt>เรียน / To</dt><dd><strong>{word("customer", "full_name", customer.full_name || "—")}</strong></dd></div>
        <div><dt>ที่อยู่</dt><dd>{word("customer", "address", customer.address || "—")}</dd></div>
        <div><dt>เลขประจำตัวผู้เสียภาษี</dt><dd>{word("customer", "tax_id", customer.tax_id || "—")}</dd></div>
        <div><dt>โทร.</dt><dd>{word("customer", "phone", customer.phone || "—")}</dd></div>
        <div><dt>ประเภทงาน</dt><dd>{shown("category", note.category)}</dd></div>
        <div><dt>งวดที่</dt><dd>{edit || note.instalment_from ? <>{shown("instalment_from", note.instalment_from)} - {shown("instalment_to", note.instalment_to)}</> : "—"}</dd></div>
      </dl>
      <dl>
        <div><dt>เลขที่ / No.</dt><dd><strong>{number}</strong></dd></div>
        <div><dt>วันที่ / Date</dt><dd>{formatLongDate(date)}</dd></div>
      </dl>
    </div>
    <p>ได้รับวางบิลจาก {word("company", "legal_name", company)} ตามรายการต่อไปนี้</p>
    <table className={styles.items}>
      <thead><tr><th scope="col">ลำดับที่<small lang="en">Item</small></th><th scope="col">รายการ</th><th scope="col">จำนวนเงินรวม<small lang="en">Total Amount</small></th><th scope="col">หมายเหตุ<small lang="en">Remark</small></th></tr></thead>
      <tbody>{note.items.map((item, index) => <tr key={index}>
        <td>{index + 1}{edit?.remove(index)}</td>
        <td>{edit?.itemPlace("title", index) ?? item.title}{edit ? <span className={styles.detail}>{edit.itemPlace("detail", index)}</span> : item.detail && <span className={styles.detail}>{dashed(item.detail)}</span>}</td>
        <td data-label="จำนวนเงินรวม">{edit?.itemPlace("amount", index) ?? formatMoney(item.amount_cents)}</td>
        <td data-label="หมายเหตุ">{edit?.itemPlace("remark", index) ?? item.remark}</td>
      </tr>)}</tbody>
    </table>
    {edit?.add}
    <div className={styles.condition}>
      <p><strong>เงื่อนไขการชำระเงิน (Payment Condition)</strong></p>
      <p className={styles.line}><span>{shown("payment_condition", note.payment_condition)}</span><strong>{total} บาท</strong></p>
      <p className={styles.words}>({contractMoneyText(totalCents)})</p>
    </div>
    <div className={styles.totals}>
      <p>ผู้ขาย {shown("seller_name", note.seller_name)} โทร. {shown("seller_phone", note.seller_phone)}</p>
      <p className={styles.total}><span>ยอดรวมทั้งสิ้น (บาท)<small lang="en">Total (Baht)</small></span><strong>{total}</strong></p>
    </div>
    <Accounts accounts={issuer?.payment_accounts ?? []} word={word} />
    <footer className={styles.footer}>
      <p>ข้าพเจ้าได้รับใบวางบิลตามรายการข้างต้นเรียบร้อยแล้ว</p>
      <div className={styles.signatures}>
        <div><SignLine label="ลงชื่อลูกค้า" /><p>({customer.full_name || "—"})</p><SignLine label="วันที่รับใบวางบิล" /><SignLine label="กำหนดชำระ" /></div>
        <div><SignLine label="ลงชื่อผู้วางบิล" /><p>({billerName})</p><p>ติดต่อเรื่องการชำระเงิน<br />{shown("payment_contact", issuer?.payment_contact && keepPhones(issuer.payment_contact))}</p></div>
      </div>
    </footer>
  </div></article>;
}

const SignLine = ({ label }: { label: string }) => <p className={styles.sign}><span>{label}</span><span /></p>;

function Accounts({ accounts, word }: { accounts: PaymentAccount[]; word: PaperWord }) {
  return <section className={styles.accounts}><p><strong>ช่องทางการชำระเงิน</strong>{accounts.length > 1 && " โอนเข้าบัญชีใดบัญชีหนึ่ง"}</p>
    <ul>{accounts.map((account, index) => {
      const bank = bankKey(account.bank), kept = (name: keyof PaymentAccount) => word("accounts", name, account[name], knownBanks.findIndex(({ key }) => key === bank));
      return <li key={index}>
        {bank && <span className={styles.mark} data-bank={bank}><Image src={`/brand/banks/${bank}.png`} alt="" width={48} height={48} unoptimized loading="eager" /></span>}
        <div><p className={styles.bank}>{kept("bank")}</p><p className={styles.accountNumber}>{kept("account_number")}</p><p>ชื่อบัญชี {kept("account_name")}</p></div>
      </li>;
    })}</ul>
  </section>;
}

/** An issued note, from what was frozen on it. */
export function SavedBillingNote({ doc, isPreview }: { doc: SavedDocument; isPreview?: boolean }) {
  const note = billingNotePayloadSchema.parse(doc.payload);
  return <BillingNotePaper issuer={doc.issuer_snapshot} customer={doc.customer_snapshot} number={doc.number ?? "—"} date={doc.document_date} note={note}
    totalCents={note.amount_cents} billerName={note.biller_name} isPreview={isPreview} />;
}
