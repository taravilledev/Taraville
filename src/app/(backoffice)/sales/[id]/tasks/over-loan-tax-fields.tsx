"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { formatMoney, overLoanTax, parseMoney } from "@/lib/sales/money";

const plain = (cents: string) => formatMoney(cents).replaceAll(",", "");
const centsOf = (value: string) => { try { return parseMoney(value); } catch { return null; } };

/** The tax follows the excess until Staff types their own amount; clearing the field hands it back to the calculation. */
export function OverLoanTaxFields({ overLoanCents, taxCents }: { overLoanCents: string; taxCents: string }) {
  const id = useId();
  const [over, setOver] = useState(overLoanCents === "0" ? "" : plain(overLoanCents));
  const [typed, setTyped] = useState(taxCents === overLoanTax(overLoanCents) ? null : plain(taxCents));
  const overCents = over.trim() ? centsOf(over) : "0";
  const calculated = overCents && overCents !== "0" ? overLoanTax(overCents) : null;
  const hint = overCents === null ? "ยอดที่กู้เกินต้องเป็นตัวเลข ทศนิยมไม่เกิน 2 ตำแหน่ง"
    : typed !== null ? `กรอกเอง${calculated ? ` ระบบคิดได้ ${formatMoney(calculated)} บาท` : ""}`
    : calculated ? `ระบบคิดจาก ${formatMoney(overCents)} × 4.3% แก้ตัวเลขเองได้`
    : "ระบบคิดให้เมื่อกรอกยอดที่กู้เกิน หรือกรอกเองได้";
  return <div className="col-span-full grid grid-cols-2 gap-4 rounded-md bg-primary-tint p-4 max-[640px]:grid-cols-1">
    <Field><FieldLabel htmlFor={`${id}-over`}>ยอดที่กู้เกินราคาซื้อจริง (บาท)</FieldLabel>
      <Input id={`${id}-over`} name="over_loan" inputMode="decimal" value={over} onChange={event => setOver(event.target.value)} aria-describedby={`${id}-over-hint`} />
      <FieldDescription id={`${id}-over-hint`}>ยอดกู้ลบราคาซื้อจริง ไม่ได้กู้เกินให้เว้นว่าง</FieldDescription></Field>
    <Field><FieldLabel htmlFor={`${id}-tax`}>ภาษีส่วนต่าง 4.3% (บาท)</FieldLabel>
      <Input id={`${id}-tax`} name="over_loan_tax" inputMode="decimal" value={typed ?? (calculated ? plain(calculated) : "")}
        onChange={event => setTyped(event.target.value)} onBlur={() => { if (!typed?.trim()) setTyped(null); }} aria-describedby={`${id}-tax-hint`} />
      <FieldDescription id={`${id}-tax-hint`} aria-live="polite">{hint}</FieldDescription>
      {typed !== null && calculated && <Button type="button" variant="outline" size="sm" className="w-fit!" onClick={() => setTyped(null)}>ใช้ยอดที่ระบบคิด</Button>}</Field>
  </div>;
}
