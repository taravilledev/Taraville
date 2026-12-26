import { Button } from "@/components/ui/button";
import { formatMoney, overLoanTax } from "@/lib/sales/money";

/** Beside the transfer-day summary: how the tax on it was worked out. It follows the excess until staff type their own amount; clearing that hands it back. */
export function OverLoanTaxNote({ overLoanCents, typedTax, isFromSummary, onReset }: { overLoanCents: string; typedTax: string | null; isFromSummary: boolean; onReset: () => void }) {
  const calculated = overLoanTax(overLoanCents);
  return <section className="grid justify-items-start gap-2"><strong>ภาษีส่วนต่าง 4.3%</strong>
    <p className="m-0 text-muted-foreground" aria-live="polite">{typedTax !== null ? `กรอกเอง${calculated !== "0" ? ` ระบบคิดได้ ${formatMoney(calculated)} บาท` : ""}`
      : calculated !== "0" ? `ระบบคิดจาก ${formatMoney(overLoanCents)} × 4.3% แก้ตัวเลขเองได้` : "ระบบคิดให้เมื่อกรอกยอดที่กู้เกินราคาซื้อจริง ไม่ได้กู้เกินให้เว้นว่าง"}</p>
    {isFromSummary && <p className="m-0 text-sm text-muted-foreground">ยอดที่กู้เกินเริ่มจากยอดยื่นกู้ในสรุปการจอง ลบราคาบ้าน ถ้าธนาคารอนุมัติไม่เท่านี้ให้แก้</p>}
    {typedTax !== null && calculated !== "0" && <Button type="button" variant="outline" size="auto" onClick={onReset}>ใช้ยอดที่ระบบคิด</Button>}
  </section>;
}
