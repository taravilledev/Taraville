"use client";

import { useRef, useState, type ComponentProps } from "react";
import { NativeSelect } from "@/components/ui/native-select";
import { formatMoney, overLoanTax } from "@/lib/sales/money";
import { readSettlement, type HouseBase, type SettlementTyped } from "@/lib/sales/settlement-draft";
import { cn } from "@/lib/utils";
import type { CustomerSnapshot } from "../../documents/[id]/contract-parts";
import type { PanelSource } from "../../documents/[id]/paper-word";
import { SettlementPaper, type Settlement } from "../../documents/[id]/settlement-paper";
import { fill, MoneyInput, paperSelect } from "./contract-places";
import { OverLoanTaxNote } from "./over-loan-tax-fields";
import { PaperForm } from "./paper-form";
import { usePaperPanels, type Panel } from "./use-paper-panels";

type Props = { action: ComponentProps<typeof PaperForm>["action"]; last: Settlement | null; base: HouseBase; /** From the loan on the booking summary; "0" when it is not over the price. */ suggestedOverLoan: string;
  facts: Pick<Settlement, "development" | "plot" | "model" | "contract_number">; customer: CustomerSnapshot; date: string; panels: Partial<Record<PanelSource, Panel>> };
const labels = { transfer_fee: "ค่าโอนกรรมสิทธิ์ (บาท)", meter: "ค่ามิเตอร์น้ำและไฟฟ้า (บาท)", mortgage_fee: "ค่าจดจำนอง (บาท)", appraisal: "ค่าประเมิน (บาท)", over_loan: "ยอดที่กู้เกินราคาซื้อจริง (บาท)", difference: "ยอดส่วนต่างของแถม (บาท)" };
// Nothing charged stays blank.
const baht = (cents: string | null | undefined) => cents && cents !== "0" ? formatMoney(cents.replace("-", "")).replaceAll(",", "") : "";

/** The transfer-day summary, typed on the paper that prints. A new one starts from the last one. */
export function SettlementPaperForm({ action, last, base, suggestedOverLoan, facts, customer, date, panels }: Props) {
  const paper = useRef<HTMLDivElement>(null);
  const { word, source, dialog } = usePaperPanels({ paper, panels });
  const [typed, setTyped] = useState<SettlementTyped>(() => ({ transfer_fee: baht(last?.transfer_fee_cents), meter: baht(last?.meter_cents), mortgage_fee: baht(last?.mortgage_fee_cents), appraisal: baht(last?.appraisal_cents),
    over_loan: baht(last ? last.over_loan_cents : suggestedOverLoan), over_loan_tax: (last?.over_loan_tax_cents ?? "0") === overLoanTax(last?.over_loan_cents ?? "0") ? null : baht(last?.over_loan_tax_cents) || "0",
    difference: baht(last?.freebies_difference_cents), difference_sign: last?.freebies_difference_cents.startsWith("-") ? "deduct" : "add", note: last?.note ?? "" }));
  const type = (change: Partial<SettlementTyped>) => setTyped(current => ({ ...current, ...change }));
  const { cents, problem, difference, price, outstanding, total } = readSettlement(typed, base);
  const calculated = overLoanTax(cents.over_loan);

  const money = (key: keyof typeof labels) => <MoneyInput name={key} aria-label={labels[key]} value={typed[key]} onChange={value => type({ [key]: value })} />;
  return <>
    <PaperForm action={action} label="บันทึกยอดวันโอน" stop={problem} paperRef={paper} title={`ลูกค้าจ่ายวันโอน ${formatMoney(total.startsWith("-") ? "0" : total)} บาท`} note="ระบบจะออกใบสรุปยอดวันโอน บันทึกใหม่ได้จนกว่าจะออกใบแจ้งชำระ"
      sources={[{ name: "ค่าใช้จ่ายวันโอน ส่วนต่างของแถม หมายเหตุ" }, source("ข้อมูลลูกค้า", "customer", "full_name"), source("ราคาบ้าน", "deal", "price"), source("เงินที่ชำระแล้ว", "paid", "paid"),
        source("แปลง", "unit", "unit"), source("แบบบ้านของแปลง", "plot", "house_model"), source("โครงการ", "project", "name")]}
      side={<OverLoanTaxNote overLoanCents={cents.over_loan} typedTax={typed.over_loan_tax} isFromSummary={!last && suggestedOverLoan !== "0"} onReset={() => type({ over_loan_tax: null })} />}
      paper={<SettlementPaper customer={customer} number={null} documentDate={date} word={word}
        settlement={{ ...facts, house_price_cents: price, house_outstanding_cents: outstanding, freebies_difference_cents: difference, total_due_cents: total, transfer_fee_cents: cents.transfer_fee, meter_cents: cents.meter, note: "" }}
        edit={{ transfer_fee: money("transfer_fee"), meter: money("meter"), mortgage_fee: money("mortgage_fee"), appraisal: money("appraisal"), difference: money("difference"),
          difference_sign: <NativeSelect name="difference_sign" aria-label="ส่วนต่างของแถม" wrapperClassName={paperSelect} className={`${fill} pr-9`} value={typed.difference_sign} onChange={event => type({ difference_sign: event.target.value === "deduct" ? "deduct" : "add" })}>
            <option value="add">ลูกค้าจ่ายเพิ่ม</option><option value="deduct">หักให้ลูกค้า</option></NativeSelect>,
          over_loan: <>ภาษีส่วนต่าง 4.3% จากยอดที่กู้เกินราคาซื้อจริง {money("over_loan")} บาท</>,
          over_loan_tax: <MoneyInput name="over_loan_tax" aria-label="ภาษีส่วนต่าง 4.3% (บาท)" value={typed.over_loan_tax ?? baht(calculated)} onChange={value => type({ over_loan_tax: value })}
            onBlur={() => { if (!typed.over_loan_tax?.trim()) type({ over_loan_tax: null }); }} />,
          note: <textarea name="note" aria-label="หมายเหตุ" rows={2} maxLength={1000} className={cn(fill, "block w-full resize-none [field-sizing:content]")} value={typed.note} onChange={event => type({ note: event.target.value })} /> }} />} />
    {dialog}
  </>;
}
