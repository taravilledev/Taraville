"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ActionForm, type ActionState } from "@/app/(backoffice)/walkin/action-form";
import { formatMoney, parseMoney } from "@/lib/sales/money";
import { paymentMethods, type IssuerIdentity } from "@/lib/sales/financial-models";
import { formatDate } from "@/lib/sales/date";
import { spreadDown } from "@/lib/sales/down-plan";
import { clearsFirstLabels, spreadTransfer, type ClearsFirst, type TransferRow } from "@/lib/sales/transfer-day";
import { Button } from "@/components/ui/button";
import { EvidenceUpload } from "../../evidence-upload";
import { ReceiptPaper } from "../../documents/[id]/receipt-paper";
import { TaravilleReceiptPaper } from "../../documents/[id]/taraville-receipt-paper";
import { checkRowClass } from "@/components/check-row";
import { NativeSelect } from "@/components/ui/native-select";
import styles from "./payment-paper.module.css";

type Action = (state: ActionState, data: FormData) => Promise<ActionState>;
type Method = keyof typeof paymentMethods;
export type PaymentPaperPreviewProps = {
  mode: "invoice" | "receipt"; brand?: "BAAN_KUNAPAP" | "TARAVILLE"; customerName: string; customerAddress?: string; label: string; amountCents: string;
  date?: string; method?: Method; payerName?: string; description?: string; grossCents?: string; creditCents?: string; receivedCents?: string;
  acceptanceDate?: string; customerPhone?: string; salesperson?: string; receiptKind?: string;
  /** Printed on Taraville papers only. */
  issuer?: IssuerIdentity | null; plot?: string | null; lines?: { label: string; amount_cents: string }[];
};
type Props = PaymentPaperPreviewProps & {
  action: Action; caseId: string; finalLabel: string; hiddenFields?: Record<string, string>;
  amountEditable?: boolean; kindOptions?: { value: string; label: string }[]; initialKind?: string;
  fixedDueDate?: string;
  /** Unpaid down payments, oldest first: the paper says which of them the typed amount covers. */
  downPlan?: { unpaid: { number: number; outstanding: string }[]; late: string };
  /** What the transfer day still owes: a short amount asks which side it clears first (ADR 0091). */
  transferRows?: TransferRow[];
  /** Taraville: this person may confirm money, so sending the form also issues the receipt (ADR 0091). */
  isReceiveNow?: boolean;
  /** Extra form content below the paper (e.g. required confirmations); it submits with the form. */
  aside?: ReactNode;
};
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

function Letterhead({ mode, brand = "BAAN_KUNAPAP", issuer }: Pick<Props, "mode" | "brand" | "issuer">) {
  return <header className={styles.letterhead}>{brand === "BAAN_KUNAPAP" ? <Image src="/brand/baan-kunapap-logo.jpg" alt="บ้านคุณภาพ" width={80} height={61} /> : <strong>{issuer?.legal_name || "ธาราวิลล์"}</strong>}
    <h3>{mode === "invoice" ? "ใบแจ้งชำระ" : "ใบเสร็จรับเงิน"}</h3><p>ตัวอย่าง · ยังไม่ออกเลขเอกสาร</p></header>;
}
export function PaymentPaperPreview({ mode, brand, customerName, customerAddress, customerPhone, salesperson, label, amountCents, date, method, payerName, description, grossCents, creditCents, receivedCents, acceptanceDate, receiptKind, issuer, plot, lines }: PaymentPaperPreviewProps) {
  if (brand !== "TARAVILLE") return <ReceiptPaper isPreview
    notice={mode === "invoice" ? "ตัวอย่างใบแจ้งชำระ · ยังไม่ออกเลข · ยังไม่เรียกเก็บ" : "ตัวอย่างใบเสร็จ · ยังไม่ออกเลข · ยังไม่ยืนยันรับเงินจริง"}
    customer={{ full_name: customerName, address: customerAddress, phone: customerPhone, salesperson }}
    label={label} description={description} amountCents={amountCents}
    paidDate={mode === "receipt" ? date : undefined} method={mode === "receipt" ? method : undefined} payerName={mode === "receipt" ? payerName : undefined}
    invoice={mode === "invoice" ? { dueDate: date, grossCents: grossCents ?? amountCents, creditCents, acceptanceDate,
      isCreditSettled: amountCents === "0" && !!creditCents && creditCents !== "0" } : undefined}
    isInstalment={mode === "invoice" || receiptKind === "instalment" || receiptKind === "design_fee"} />;
  const isInvoice = mode === "invoice";
  return <TaravilleReceiptPaper isPreview notice={isInvoice ? "ตัวอย่างใบแจ้งชำระ · ยังไม่ออกเลข · ยังไม่เรียกเก็บ" : "ตัวอย่างใบเสร็จ · ยังไม่ออกเลข · ยังไม่ยืนยันรับเงินจริง"}
    issuer={issuer} customer={{ full_name: customerName, address: customerAddress, phone: customerPhone }} plot={plot}
    label={label} description={description} amountCents={amountCents}
    date={isInvoice ? today() : undefined} paidDate={isInvoice ? undefined : date} method={method} payerName={payerName}
    invoice={isInvoice ? { dueDate: date, grossCents: grossCents ?? amountCents, creditCents, receivedCents, isCreditSettled: amountCents === "0" && !!creditCents && creditCents !== "0" } : undefined}
    lines={lines} isInstalment={isInvoice || receiptKind === "instalment"} />;
}

function TransferChoice({ left, value, onChange }: { left: { house: string; charges: string }; value: ClearsFirst; onChange?: (value: ClearsFirst) => void }) {
  const rest = [["ค่าบ้าน", left.house], ["ค่าใช้จ่ายวันโอน", left.charges]].filter(([, cents]) => cents !== "0").map(([name, cents]) => `${name} ${formatMoney(cents)} บาท`).join(" และ ");
  return <div className={onChange ? styles.evidence : "grid gap-2"}>
    {onChange ? <fieldset className="grid gap-2"><legend className="mb-2 font-semibold">ยอดรับไม่ครบ ให้ตัดรายการไหนก่อน</legend>
      {(Object.keys(clearsFirstLabels) as ClearsFirst[]).map(key => <label key={key} className={checkRowClass}>
        <input type="radio" name="clears_first" value={key} checked={value === key} onChange={() => onChange(key)} />{clearsFirstLabels[key]}</label>)}
    </fieldset> : <><input type="hidden" name="clears_first" value={value} /><p>ตัด{clearsFirstLabels[value]}</p></>}
    <p aria-live="polite">หลังรับเงินนี้ยังค้าง {rest}</p>
  </div>;
}

function DownPlanHint({ plan, amount, onFill }: { plan: NonNullable<Props["downPlan"]>; amount: string; onFill?: (cents: string) => void }) {
  const next = plan.unpaid[0];
  if (!next) return null;
  const { first, last, short, over } = spreadDown(plan.unpaid, amount);
  return <div className="grid gap-3">
    {onFill && <div className="flex flex-wrap gap-3">
      <Button type="button" variant="outline" size="auto" onClick={() => onFill(next.outstanding)}>งวด {next.number} ให้ครบ {formatMoney(next.outstanding)}</Button>
      {plan.late !== "0" && plan.late !== next.outstanding && <Button type="button" variant="outline" size="auto" onClick={() => onFill(plan.late)}>ที่เลยกำหนดทั้งหมด {formatMoney(plan.late)}</Button>}
    </div>}
    <p aria-live="polite">{amount === "0" ? "ใส่เท่าที่ลูกค้าจ่ายจริง ระบบตัดงวดเก่าสุดก่อน"
      : over !== "0" ? `เกินดาวน์ที่ยังไม่ชำระ ${formatMoney(over)} บาท`
      : `ตัดงวด ${first === last ? last : `${first} ถึง ${last}`}${short === "0" ? " ครบพอดี" : ` งวด ${last} ยังขาด ${formatMoney(short)} บาท`}`}</p>
  </div>;
}

export function PaymentPaper({ mode, brand, action, caseId, customerName, customerAddress, customerPhone, salesperson, label, amountCents, finalLabel,
  grossCents, creditCents, receivedCents, hiddenFields = {}, amountEditable = false, kindOptions, initialKind = "unallocated", description: initialDescription = label,
  fixedDueDate, acceptanceDate, downPlan, aside, issuer, plot, isReceiveNow = false, transferRows, lines }: Props) {
  const [isReview, setIsReview] = useState(false);
  const [date, setDate] = useState(mode === "invoice" ? fixedDueDate ?? "" : today());
  const [method, setMethod] = useState<Method>("cash");
  const [payerName, setPayerName] = useState(customerName);
  const [description, setDescription] = useState(initialDescription);
  const [amount, setAmount] = useState(amountCents === "0" && amountEditable ? "" : formatMoney(amountCents).replaceAll(",", ""));
  const [kind, setKind] = useState(initialKind);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (isReview) heading.current?.focus(); }, [isReview]);
  let previewAmount = amountCents;
  if (amountEditable) { try { previewAmount = parseMoney(amount); } catch { previewAmount = "0"; } }
  const [clearsFirst, setClearsFirst] = useState<ClearsFirst>("house");
  const transfer = transferRows && previewAmount !== "0" ? spreadTransfer(transferRows, previewAmount, clearsFirst) : null;
  async function submit(state: ActionState, data: FormData): Promise<ActionState> {
    if (isReview) return action(state, data);
    const submittedDate = String(data.get(mode === "invoice" ? "due_date" : "paid_date") ?? "");
    if (mode === "invoice" && fixedDueDate && submittedDate !== fixedDueDate) return { error: "วันครบกำหนดต้องตรงกับวันที่ตรวจรับจริงบวก 30 วัน" };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(submittedDate) || (mode === "receipt" && submittedDate > today())) return { error: "ตรวจวันที่ในเอกสารให้ถูกต้อง" };
    if (mode === "receipt" && (!payerName.trim() || !description.trim())) return { error: "กรอกชื่อผู้ชำระและรายละเอียดให้ครบ" };
    if (mode === "receipt" && method !== "cash" && !data.get("proof_path")) return { error: "แนบหลักฐานเงินโอนหรือเช็คก่อนดูตัวอย่าง" };
    if (amountEditable && previewAmount === "0") return { error: "กรอกยอดรับมากกว่า 0 และทศนิยมไม่เกิน 2 ตำแหน่ง" };
    if (downPlan && spreadDown(downPlan.unpaid, previewAmount).over !== "0") return { error: "ยอดรับมากกว่าดาวน์ที่ยังไม่ชำระ กรุณาตรวจยอดที่รับ" };
    if (transfer && transfer.over !== "0") return { error: "ยอดรับมากกว่ายอดวันโอนที่ค้างอยู่ กรุณาตรวจยอดที่รับ" };
    setDate(submittedDate);
    setIsReview(true);
    return { error: "" };
  }
  const currentLabel = kindOptions?.find(option => option.value === kind)?.label ?? label;
  return <div className={styles.editor}><p className={styles.hint}>แก้ช่องบนเอกสาร แล้วตรวจตัวอย่างก่อนยืนยัน</p>
    <ActionForm action={submit} label={isReview ? isReceiveNow ? "รับเงินและออกใบเสร็จ" : finalLabel : "ดูตัวอย่างเอกสาร"}
      secondaryAction={isReview ? { label: "กลับไปแก้บนเอกสาร", onClick: () => setIsReview(false) } : undefined}>
      {Object.entries(hiddenFields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      {isReview ? <><h3 ref={heading} tabIndex={-1}>ตรวจเอกสารก่อน{mode === "invoice" ? "ออกใบแจ้งชำระ" : isReceiveNow ? "รับเงินและออกใบเสร็จ" : "ส่งตรวจยืนยัน"}</h3>
        <PaymentPaperPreview mode={mode} brand={brand} customerName={customerName} customerAddress={customerAddress} customerPhone={customerPhone} salesperson={salesperson}
          label={currentLabel} amountCents={previewAmount} receiptKind={hiddenFields.kind ?? kind}
          date={date} method={method} payerName={payerName} description={description} grossCents={grossCents} creditCents={creditCents} receivedCents={receivedCents} acceptanceDate={acceptanceDate} issuer={issuer} plot={plot} lines={transfer?.lines ?? lines} />
        <input type="hidden" name={mode === "invoice" ? "due_date" : "paid_date"} value={date} />
        {mode === "receipt" && <><input type="hidden" name="method" value={method} /><input type="hidden" name="payer_name" value={payerName} />
          <input type="hidden" name="description" value={description} /></>}
        {amountEditable && <input type="hidden" name="amount" value={amount} />}{kindOptions && <input type="hidden" name="kind" value={kind} />}
        {mode === "invoice" && <label className={checkRowClass}><input type="checkbox" name="confirmed" required />ตรวจงวด ยอดเงิน และวันครบกำหนดแล้ว</label>}
        {isReceiveNow && <label className={checkRowClass}><input type="checkbox" name="funds_confirmed" required />ตรวจสอบยอด วันที่ วิธีรับเงิน และได้รับเงินจริงแล้ว</label>}
      </> : <article className={styles.paper} aria-label={mode === "invoice" ? "แก้ไขใบแจ้งชำระบนเอกสาร" : "เตรียมใบเสร็จบนเอกสาร"}>
        <Letterhead mode={mode} brand={brand} issuer={issuer} /><dl className={styles.facts}><div><dt>ลูกค้า</dt><dd>{customerName}</dd></div>
          {customerAddress && <div><dt>ที่อยู่</dt><dd>{customerAddress}</dd></div>}
          {brand === "TARAVILLE" && <div><dt>แปลงที่</dt><dd>{plot || "—"}</dd></div>}</dl>
        <div className={styles.fields}><label>{mode === "invoice" ? "วันครบกำหนดชำระ" : "วันที่ได้รับเงินจริง"}<input type="date" name={mode === "invoice" ? "due_date" : "paid_date"} required value={date} readOnly={mode === "invoice" && !!fixedDueDate} max={mode === "receipt" ? today() : undefined} onChange={event => setDate(event.target.value)} />
          {mode === "invoice" && fixedDueDate && acceptanceDate && <small>คำนวณจากวันที่ตรวจรับจริง {formatDate(acceptanceDate)} + 30 วันปฏิทิน ตามสัญญา</small>}</label>
          {mode === "receipt" && <><label>ชื่อผู้ชำระ<input name="payer_name" value={payerName} required maxLength={300} onChange={event => setPayerName(event.target.value)} /></label>
            <label>วิธีรับเงิน<NativeSelect wrapperClassName="w-full" className="pr-9!" name="method" value={method} onChange={event => setMethod(event.target.value as Method)}>{Object.entries(paymentMethods).map(([value, name]) => <option key={value} value={value}>{name}</option>)}</NativeSelect></label></>}
        </div>
        <table className={styles.table}><thead><tr><th scope="col">รายการ</th><th scope="col">จำนวนเงิน (บาท)</th></tr></thead><tbody><tr><td>
          {kindOptions && <label>ประเภทเงินรับ<NativeSelect wrapperClassName="w-full" className="pr-9!" name="kind" value={kind} onChange={event => setKind(event.target.value)}>{kindOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</NativeSelect></label>}
          {mode === "receipt" ? <label>รายละเอียดในใบเสร็จ<textarea name="description" required maxLength={1000} value={description} onChange={event => setDescription(event.target.value)} /></label> : label}
        </td><td>{amountEditable ? <label>จำนวนเงินรับ (บาท)<input name="amount" inputMode="decimal" required value={amount} maxLength={20} onChange={event => setAmount(event.target.value)} /></label> : formatMoney(grossCents ?? amountCents)}</td></tr>
          {creditCents && creditCents !== "0" && <tr><td>หักเครดิตเงินที่รับไว้แล้ว</td><td>{formatMoney(creditCents)}</td></tr>}
          {receivedCents && receivedCents !== "0" && <tr><td>หักเงินที่ชำระแล้ว</td><td>{formatMoney(receivedCents)}</td></tr>}</tbody>
          <tfoot><tr><th scope="row">{mode === "invoice" ? "ยอดเรียกเก็บ" : isReceiveNow ? "ยอดรับ" : "ยอดรับที่รอยืนยัน"}</th><td>{amountEditable ? amount || "—" : formatMoney(amountCents)}</td></tr></tfoot></table>
        <p className={styles.note}>{mode === "invoice" ? fixedDueDate ? "วันครบกำหนดคำนวณตามเงื่อนไขสัญญา · ยังไม่นับเป็นเงินรับจริง" : "เลือกวันครบกำหนดก่อนออกบิล · ยังไม่นับเป็นเงินรับจริง" : isReceiveNow ? "ใบเสร็จออกเลขเมื่อกดรับเงินในขั้นถัดไป" : amountEditable ? "ยังไม่นับเป็นเงินรับจริง ต้องให้ผู้มีสิทธิ์ยืนยันก่อนออกใบเสร็จ" : "รับเต็มยอดบิลครั้งเดียวและแก้ยอดไม่ได้ · ยังไม่นับเป็นเงินรับจริง"}</p>
      </article>}
      {transfer?.needsChoice && <TransferChoice left={transfer} value={clearsFirst} onChange={isReview ? undefined : setClearsFirst} />}
      {downPlan && <DownPlanHint plan={downPlan} amount={previewAmount} onFill={isReview ? undefined : value => setAmount(formatMoney(value).replaceAll(",", ""))} />}
      {aside}
      {mode === "receipt" && <aside className={styles.evidence} hidden={isReview}><h3>หลักฐานการรับเงิน</h3><EvidenceUpload caseId={caseId} />
        <p>โอนเงินและเช็คต้องแนบหลักฐานก่อน{isReceiveNow ? "ออกใบเสร็จ" : "ส่งตรวจยืนยัน"}</p></aside>}
    </ActionForm>
  </div>;
}
