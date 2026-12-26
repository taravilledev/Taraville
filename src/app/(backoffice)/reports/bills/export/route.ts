import { requireStaff } from "@/lib/supabase/staff";
import { daysBetween, owed, paidPart, received, reportDay } from "@/lib/reports/model";
import { paymentMethods } from "@/lib/sales/financial-models";
import { brandLabels } from "@/lib/sales/models";
import { plainBaht } from "@/lib/stock/bill-labels";
import { bangkokToday } from "@/lib/stock/payment-input";
import { csvCell } from "@/lib/walkin/lead-csv";
import { csvResponse, errorResponse } from "../../money";
import { billQuery, loadBills } from "../bill-query";

/** The list on the screen, bills or receipts, with every amount in its own column. */
export async function GET(request: Request) {
  const { supabase, staff } = await requireStaff();
  if (staff.role !== "executive") return errorResponse("รายงานนี้เปิดได้เฉพาะผู้บริหาร", 403);
  const today = bangkokToday();
  const query = billQuery(Object.fromEntries(new URL(request.url).searchParams), today);
  const { found: { bills, receipts } } = await loadBills(supabase, query);
  if (query.show === "bills") return csvResponse([
    ["ครบกำหนด", "เกินกำหนด (วัน)", "ลูกค้า", "โครงการ", "แบรนด์", "เลขที่ใบแจ้งชำระ", "ค่าอะไร", "ออกใบเมื่อ", "ยอดในใบ", "รับแล้ว", "จ่ายแล้วรอยืนยัน", "ยังไม่ได้รับ"].map(csvCell),
    ...bills.map(bill => [reportDay(bill.due_date), String(Math.max(0, daysBetween(bill.due_date, today))), bill.customer, bill.code, brandLabels[bill.brand], bill.number, bill.label, reportDay(bill.issued_on)].map(csvCell)
      .concat([bill.billed_cents, paidPart(bill), bill.waiting_cents, bill.outstanding_cents].map(plainBaht))),
    [csvCell(`รวม ณ ${reportDay(today)}`), ...Array<string>(10).fill(""), plainBaht(owed(bills))],
  ], `unpaid-bills-${today}`);
  return csvResponse([
    ["วันที่รับเงิน", "ลูกค้า", "โครงการ", "แบรนด์", "เลขที่ใบเสร็จ", "ค่าอะไร", "จ่ายตามใบแจ้งชำระ", "จ่ายด้วย", "จำนวนเงิน"].map(csvCell),
    ...receipts.map(receipt => [...[reportDay(receipt.paid_date), receipt.customer, receipt.code, brandLabels[receipt.brand], receipt.number, receipt.label, receipt.bills.join(", ") || "ไม่มีใบแจ้งชำระ", paymentMethods[receipt.method]].map(csvCell), plainBaht(receipt.amount_cents)]),
    [csvCell(`รวม ${query.period.label}`), ...Array<string>(7).fill(""), plainBaht(received(receipts))],
  ], `receipts-${query.period.from}-${query.period.to}`);
}
