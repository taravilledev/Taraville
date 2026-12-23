// The payment form's rules (ADR 0094): the 3% withholding sum, and form text to what stock_record_project_payment takes.
// Pure: the form uses it to show the first problem before it sends, the Server Action uses it again on what arrives.

export const WITHHOLDING_MODES = ["none", "deducted", "company"] as const;
export type WithholdingMode = (typeof WITHHOLDING_MODES)[number];

/**
 * 3% withholding on a satang amount. `deducted`: the amount is what was agreed and the payee gets the rest (86,500 -> 2,595).
 * `company`: the amount is what the payee gets and the company adds the tax on top (8,000 -> 8,000 / 0.97 - 8,000 = 247.42).
 */
export function withholdingFor(mode: WithholdingMode, amountCents: string): string {
  if (mode === "none") return "0";
  const [amount, base] = [BigInt(amountCents), BigInt(mode === "deducted" ? 100 : 97)];
  const two = BigInt(2);
  return ((amount * BigInt(3) * two + base) / (base * two)).toString(); // round half up
}

/** What the payee gets, or null when the tax leaves nothing. */
export function netFor(mode: WithholdingMode, amountCents: string, withheldCents: string): string | null {
  const net = BigInt(amountCents) - (mode === "deducted" ? BigInt(withheldCents) : BigInt(0));
  return net > BigInt(0) ? net.toString() : null;
}

/** "86,500.00" to satang; null when it is not an amount with at most two decimals. */
export function bahtToCents(text: string): string | null {
  const match = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(text.replace(/[,\s]/g, ""));
  return match ? (BigInt(match[1]) * BigInt(100) + BigInt((match[2] ?? "").padEnd(2, "0"))).toString() : null;
}

export type PaymentFields = {
  projectId: string; plotId: string; categoryId: string; payee: string; detail: string; claimedOn: string; isPaid: boolean; paidOn: string;
  mode: WithholdingMode; amount: string; withheld: string; taxBillCompany: string;
};
export type PaymentProblem = { field: keyof PaymentFields; error: string };

const day = /^\d{4}-\d{2}-\d{2}$/;
export const PAID_DATE_RULE = "กรุณาใส่วันที่จ่าย ไม่เกินวันนี้";
export const isPaidDate = (value: string, today: string) => day.test(value) && value <= today;
/** The Bangkok calendar day as "2026-12-23". */
export const bangkokToday = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Bangkok" });
/** `today` is the Bangkok calendar day. `withheld` is read only when a withholding mode is on. */
export function paymentAmounts(fields: PaymentFields, today: string): PaymentProblem | { netCents: string; withheldCents: string } {
  if (!fields.projectId) return { field: "projectId", error: "กรุณาเลือกโครงการ" };
  if (!fields.categoryId) return { field: "categoryId", error: "กรุณาเลือกประเภทค่าใช้จ่าย" };
  if (!fields.payee.trim()) return { field: "payee", error: "กรุณาใส่ชื่อผู้รับเงิน" };
  if (!day.test(fields.claimedOn) || fields.claimedOn > today) return { field: "claimedOn", error: "กรุณาใส่วันที่เบิก ไม่เกินวันนี้" };
  // A blank paid date on a paid payment means the claim date. A waiting payment has none yet.
  if (fields.isPaid && fields.paidOn && !isPaidDate(fields.paidOn, today)) return { field: "paidOn", error: PAID_DATE_RULE };
  const amount = bahtToCents(fields.amount);
  if (!amount || amount === "0") return { field: "amount", error: "กรุณาใส่ยอดเงินมากกว่า 0 ทศนิยมไม่เกิน 2 ตำแหน่ง" };
  const withheld = fields.mode === "none" ? "0" : bahtToCents(fields.withheld);
  if (withheld === null) return { field: "withheld", error: "กรุณาใส่ภาษีที่หักเป็นตัวเลข ทศนิยมไม่เกิน 2 ตำแหน่ง" };
  const net = netFor(fields.mode, amount, withheld);
  if (net === null) return { field: "withheld", error: "ภาษีที่หักต้องน้อยกว่ายอดเงิน" };
  return { netCents: net, withheldCents: withheld };
}
