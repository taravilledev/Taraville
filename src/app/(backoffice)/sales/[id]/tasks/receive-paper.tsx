"use client";

import { useId, useRef, useState } from "react";
import type { ActionState } from "@/app/(backoffice)/walkin/action-form";
import { checkRowClass } from "@/components/check-row";
import { Button } from "@/components/ui/button";
import { todayInBangkok } from "@/lib/sales/date";
import { spreadDown } from "@/lib/sales/down-plan";
import { paymentKinds, type IssuerIdentity, type paymentMethods } from "@/lib/sales/financial-models";
import { formatMoney, parseMoney } from "@/lib/sales/money";
import { clearsFirstLabels, spreadTransfer, type ClearsFirst, type TransferRow } from "@/lib/sales/transfer-day";
import type { PaperCustomer } from "@/lib/sales/paper-customer";
import type { PanelSource } from "../../documents/[id]/paper-word";
import { MoneyPaper, type PaperBrand } from "./money-paper";
import { SlipUpload } from "../../slip-upload";
import { cn } from "@/lib/utils";
import { fill, MoneyInput } from "./contract-places";
import { PaperForm, type Stop } from "./paper-form";
import { usePaperPanels, type Panel } from "./use-paper-panels";

type Method = keyof typeof paymentMethods;
type Kind = keyof typeof paymentKinds;
/** What the money is for. `owed` "0" means nothing to compare the amount with, so it starts empty. */
type Item = { kind: Kind; description: string; owed: string; /** The amount of a bill that is only paid whole. */ isFixed?: boolean };
type Props = {
  action: (state: ActionState, data: FormData) => Promise<ActionState>; caseId: string;
  brand: PaperBrand; customer: PaperCustomer; issuer?: IssuerIdentity | null; plot?: string | null; houseName?: string | null;
  /** This person may confirm money, so sending the form also issues the receipt (ADR 0091). */
  isReceiveNow: boolean;
  /** More than one item asks which one the money is for. */
  items: Item[]; hiddenFields?: Record<string, string>;
  /** Unpaid down payments, oldest first: the form says which of them the typed amount covers. */
  downPlan?: { unpaid: { number: number; outstanding: string }[]; late: string };
  /** What the transfer day still owes: a short amount asks which side it clears first (ADR 0091). */
  transferRows?: TransferRow[];
  panels: Partial<Record<PanelSource, Panel>>;
};
const methods: { value: Method; label: string; proof: string }[] = [
  { value: "cash", label: "เงินสด", proof: "หลักฐานการรับเงิน (ไม่บังคับ)" },
  { value: "transfer", label: "โอน", proof: "สลิปโอนเงิน (ต้องแนบ)" },
  { value: "cheque", label: "เช็ค", proof: "รูปเช็คที่เรียกเก็บแล้ว (ต้องแนบ)" },
];
const inline = "flex items-center gap-2 whitespace-nowrap max-[680px]:flex-[1_1_100%]";
const typed = (cents: string) => cents === "0" ? "" : formatMoney(cents).replaceAll(",", "");
const downText = (first: number, last: number) => `เงินดาวน์งวด ${first === last ? last : `${first} ถึง ${last}`}`;

/** Receiving money: the receipt itself, with the places to fill open on it. */
export function ReceivePaper({ action, brand, caseId, customer, issuer, plot, houseName, isReceiveNow, items, hiddenFields = {}, downPlan, transferRows, panels }: Props) {
  const paperRef = useRef<HTMLDivElement>(null), slipId = useId();
  const { word, source, dialog } = usePaperPanels({ paper: paperRef, panels });
  const [kind, setKind] = useState(items[0].kind);
  const [method, setMethod] = useState<Method>("cash");
  const [date, setDate] = useState(todayInBangkok);
  // Null until the person types: the suggestion then follows the customer, the chosen item and the amount.
  const [ownPayer, setOwnPayer] = useState<string | null>(null);
  const [ownAmount, setOwnAmount] = useState<string | null>(null);
  const [ownDescription, setOwnDescription] = useState<string | null>(null);
  const [clearsFirst, setClearsFirst] = useState<ClearsFirst>("house");
  const [proof, setProof] = useState({ path: "", isPending: false });
  const [checked, setChecked] = useState("");

  const item = items.find(candidate => candidate.kind === kind) ?? items[0];
  const amount = ownAmount ?? typed(item.owed), payer = ownPayer ?? customer.full_name;
  let cents = "0";
  try { cents = parseMoney(amount.replaceAll(",", "")); } catch { /* shown as "no amount yet" */ }
  const hasAmount = cents !== "0";
  const down = downPlan && hasAmount ? spreadDown(downPlan.unpaid, cents) : null;
  const transfer = transferRows && hasAmount ? spreadTransfer(transferRows, cents, clearsFirst) : null;
  const description = ownDescription ?? (down ? downText(down.first, down.last) : item.description);
  const left = BigInt(item.owed) - BigInt(cents);
  // Changing anything on the paper takes the tick away: there is no second screen to catch it.
  const shown = JSON.stringify([kind, method, payer, date, amount, description, clearsFirst, proof.path, customer, plot, issuer, transferRows]);

  const over = down?.over ?? transfer?.over ?? "0";
  const problem: Stop | null = !hasAmount ? { why: "ใส่จำนวนเงินที่รับ มากกว่า 0 และทศนิยมไม่เกิน 2 ตำแหน่ง", field: "amount" }
    : over !== "0" ? { why: `ยอดรับมากกว่า${down ? "ดาวน์ที่ยังไม่ชำระ" : "ยอดวันโอนที่ค้างอยู่"} ${formatMoney(over)} บาท กรุณาตรวจยอดที่รับ`, field: "amount" }
    : !description.trim() ? { why: "ใส่รายการในใบเสร็จ", field: "description" }
    : !payer.trim() ? { why: "ใส่ชื่อผู้ชำระ", field: "payer_name" }
    : !/^\d{4}-\d{2}-\d{2}$/.test(date) || date > todayInBangkok() ? { why: "ตรวจวันที่รับเงินจริงให้ถูกต้อง", field: "paid_date" }
    : proof.isPending ? { why: "รอให้อัปโหลดไฟล์เสร็จก่อน", isTick: true }
    : method !== "cash" && !proof.path ? { why: method === "transfer" ? "แนบสลิปโอนเงินก่อน" : "แนบรูปเช็คก่อน", onGo: () => document.getElementById(slipId)?.querySelector<HTMLElement>("input[type=file]")?.focus() }
    : null;
  const effect = transfer ? [["ค่าบ้าน", transfer.house], ["ค่าใช้จ่ายวันโอน", transfer.charges]].filter(([, value]) => value !== "0")
      .map(([name, value]) => `${name} ${formatMoney(value)} บาท`).join(" และ ").replace(/^(?=.)/, "หลังรับเงินนี้ยังค้าง ") || "รับครบยอดวันโอน"
    : down ? `ตัด${downText(down.first, down.last)}${down.short === "0" ? " ครบพอดี" : ` งวด ${down.last} ยังขาด ${formatMoney(down.short)} บาท`}`
    : item.owed === "0" ? kind === "unallocated" ? "ยังไม่ตัดยอดงวดใด" : ""
    : left > BigInt(0) ? `ยังค้างอีก ${formatMoney(left.toString())} บาท` : left < BigInt(0) ? `เกินยอดที่ค้าง ${formatMoney((-left).toString())} บาท` : "ครบยอดที่ค้าง";

  const stop = problem ?? (isReceiveNow && checked !== shown ? { why: `${effect} ติ๊กยืนยันว่าได้รับเงินแล้วก่อน`.trim(), field: "funds_confirmed", isTick: true } : null);

  const next = downPlan?.unpaid[0];
  const fills = [next ? [`งวด ${next.number} ให้ครบ`, next.outstanding] : ["ใส่ยอดค้าง", item.isFixed ? "0" : item.owed], ...(downPlan ? [["ที่เลยกำหนดทั้งหมด", downPlan.late]] : [])]
    .filter(([, value], index, all) => value !== "0" && value !== cents && all.findIndex(row => row[1] === value) === index);
  const amountInput = <MoneyInput className="w-36 font-bold! max-[680px]:w-28" name="amount" aria-label="จำนวนเงินรับ (บาท)" placeholder="0.00" value={amount} onChange={setOwnAmount} />;

  const chosen = methods.find(option => option.value === method)!;
  return <>
    <PaperForm action={action} label={isReceiveNow ? "รับเงินและออกใบเสร็จ" : "ส่งรายการรับเงินเพื่อตรวจยืนยัน"}
      stop={stop} paperRef={paperRef} title={`รับ ${formatMoney(cents)} บาท ${chosen.label}`} note={effect || "พร้อมบันทึก"}
      sources={[{ name: item.isFixed ? "วิธีชำระ วันที่รับ" : "ยอดเงิน วิธีชำระ วันที่รับ" }, source("ข้อมูลลูกค้า", "customer", "full_name"), ...(panels.unit ? [source("แปลงที่จอง", "unit", "unit")] : []),
        ...(transferRows ? [source("รายการวันโอน", "deal", "label")] : item.isFixed ? [source("ยอดเงิน", "deal", "amount")] : []), source("บริษัทผู้ออกใบเสร็จ", "company", "legal_name")]}
      side={<>
        {Object.entries(hiddenFields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
        {items.length > 1 ? <fieldset className="m-0 grid min-w-0 border-0 p-0"><legend className="p-0 font-bold">ประเภทเงินรับ</legend>
          {items.map(option => <label key={option.kind} className={checkRowClass}><input type="radio" name="kind" value={option.kind} checked={kind === option.kind} onChange={() => setKind(option.kind)} />{paymentKinds[option.kind]}</label>)}
        </fieldset> : <input type="hidden" name="kind" value={kind} />}
        {fills.length > 0 && <div className="grid gap-2">{fills.map(([name, value]) => <Button key={name} type="button" variant="outline" size="auto" onClick={() => setOwnAmount(typed(value))}>{name} {formatMoney(value)}</Button>)}</div>}
        {transfer?.needsChoice && <fieldset className="m-0 grid min-w-0 border-0 p-0"><legend className="p-0 font-bold">ยอดรับไม่ครบ ให้ตัดรายการไหนก่อน</legend>
          {(Object.keys(clearsFirstLabels) as ClearsFirst[]).map(key => <label key={key} className={checkRowClass}>
            <input type="radio" name="clears_first" value={key} checked={clearsFirst === key} onChange={() => setClearsFirst(key)} />{clearsFirstLabels[key]}</label>)}
        </fieldset>}
        <div id={slipId}><SlipUpload caseId={caseId} title={chosen.proof} isRequired={method !== "cash"} path={proof.path} isPending={proof.isPending} onChange={(path, isPending) => setProof({ path, isPending })} /></div>
        {isReceiveNow ? <label className={cn(checkRowClass, "my-0")}><input type="checkbox" name="funds_confirmed" checked={checked === shown} onChange={event => setChecked(event.target.checked ? shown : "")} />ได้รับเงินจริงแล้ว และตรวจใบเสร็จนี้แล้ว</label>
          : <p className="m-0 text-muted-foreground">ยังไม่นับเป็นเงินรับจริง ต้องให้ผู้มีสิทธิ์ยืนยันก่อนออกใบเสร็จ</p>}
        {/* The transfer-day paper lists its own rows, so its description is not typed. */}
        {transferRows && <input type="hidden" name="description" value={description} />}
      </>}
      paper={<MoneyPaper brand={brand} isPreview isDetachedHouse word={word} issuer={issuer} customer={customer} plot={plot} houseName={houseName} date={todayInBangkok()} label={paymentKinds[kind]} description={description} amountCents={cents}
        isInstalment={kind === "instalment" || kind === "design_fee"} lines={transfer?.lines} edit={{
          payment: <>
            <fieldset className="flex gap-1.5"><legend className="sr-only">วิธีรับเงิน</legend>
            {methods.map(option => <label key={option.value} className={cn(fill, "relative flex cursor-pointer items-center gap-1.5 px-3 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary", method === option.value && "font-bold")}><input className="absolute inset-0 m-0 size-full cursor-pointer opacity-0" type="radio" name="method" value={option.value} checked={method === option.value} onChange={() => setMethod(option.value)} />
              <span className="inline-grid size-[1em] place-items-center border border-dotted border-current leading-none" aria-hidden="true">{method === option.value ? "✓" : ""}</span>{option.label}</label>)}</fieldset>
          <label className={inline}>ผู้ชำระ<input className={cn(fill, "w-52 max-[680px]:flex-1")} name="payer_name" required maxLength={300} value={payer} onChange={event => setOwnPayer(event.target.value)} /></label>
          <label className={inline}>รับเงินจริง<input className={cn(fill, "w-40 max-[680px]:flex-1")} type="date" name="paid_date" required max={todayInBangkok()} value={date} onChange={event => setDate(event.target.value)} /></label>
        </>,
        ...(transferRows ? { total: amountInput } : {
          item: <textarea className={cn(fill, "block w-full resize-none [field-sizing:content]")} name="description" aria-label="รายการในใบเสร็จ" rows={1} required maxLength={1000} placeholder="เช่น เงินรับล่วงหน้า" value={description} onChange={event => setOwnDescription(event.target.value)} />,
          amount: item.isFixed ? undefined : amountInput }),
        }} />} />
    {dialog}
  </>;
}
