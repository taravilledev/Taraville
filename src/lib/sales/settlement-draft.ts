import { typedCents } from "./booking-terms";
import { overLoanTax } from "./money";

const chargeNames = { transfer_fee: "ค่าโอนกรรมสิทธิ์", meter: "ค่ามิเตอร์น้ำและไฟฟ้า", mortgage_fee: "ค่าจดจำนอง", appraisal: "ค่าประเมิน", over_loan: "ยอดที่กู้เกินราคาซื้อจริง", over_loan_tax: "ภาษีส่วนต่าง", difference: "ส่วนต่างของแถม" };
type Charge = keyof typeof chargeNames;
/** The tax is null until staff type their own: it then follows the over-loan amount. */
export type SettlementTyped = Record<Exclude<Charge, "over_loan_tax">, string> & { over_loan_tax: string | null; difference_sign: "add" | "deduct"; note: string };
/** The house before any gift difference; no more than `deductible` can still be taken off the last payment. */
export type HouseBase = { price: string; outstanding: string; deductible: string };

/** The over-loan amount to start from: the loan asked for on the booking summary, less the price of the house. */
export const suggestedOverLoan = (mortgageCents: string | null | undefined, priceCents: string) => {
  const over = BigInt(mortgageCents ?? "0") - BigInt(priceCents);
  return over > BigInt(0) ? over.toString() : "0";
};

/** What is typed on the transfer-day summary, worked out the way it is saved. */
export function readSettlement(typed: SettlementTyped, base: HouseBase) {
  const read = (key: Charge) => key === "over_loan_tax" && typed.over_loan_tax === null ? overLoanTax(typedCents(typed.over_loan) ?? "0") : typedCents(typed[key] ?? "");
  const keys = Object.keys(chargeNames) as Charge[], values = Object.fromEntries(keys.map(key => [key, read(key)])) as Record<Charge, string | null>;
  const cents = Object.fromEntries(keys.map(key => [key, values[key] ?? "0"])) as Record<Charge, string>;
  const difference = BigInt(cents.difference) * BigInt(typed.difference_sign === "deduct" ? -1 : 1);
  const outstanding = BigInt(base.outstanding) + difference;
  const total = [cents.transfer_fee, cents.meter, cents.mortgage_fee, cents.appraisal, cents.over_loan_tax].reduce((sum, value) => sum + BigInt(value), outstanding);
  const wrong = keys.find(key => values[key] === null);
  const problem: { why: string; field: Charge } | null = wrong ? { why: `${chargeNames[wrong]}ต้องเป็นตัวเลข ทศนิยมไม่เกิน 2 ตำแหน่ง`, field: wrong }
    : difference + BigInt(base.deductible) < BigInt(0) ? { why: "หักส่วนต่างของแถมมากกว่ายอดคงเหลือวันโอน", field: "difference" } : null;
  return { cents, problem, difference: difference.toString(), price: (BigInt(base.price) + difference).toString(), outstanding: outstanding.toString(), total: total.toString() };
}
