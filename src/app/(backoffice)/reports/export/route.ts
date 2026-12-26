import { requireStaff } from "@/lib/supabase/staff";
import { BILL_GROUPS, costLines, moneyLines, receiptLines, reportDay, reportPeriod, salesLines, siteLines, type BillGroup, type Pair } from "@/lib/reports/model";
import { brandLabels } from "@/lib/sales/models";
import { plainBaht } from "@/lib/stock/bill-labels";
import { costGroupLabel } from "@/lib/stock/cost-view";
import { bangkokToday } from "@/lib/stock/payment-input";
import { csvCell } from "@/lib/walkin/lead-csv";
import { projectName } from "../../costs/project-name";
import { loadCompany } from "../company-query";
import { csvResponse, errorResponse } from "../money";

/** Every number of the page as one flat list, so a spreadsheet can filter it by its first column. */
export async function GET(request: Request) {
  const { supabase, staff } = await requireStaff();
  if (staff.role !== "executive") return errorResponse("รายงานนี้เปิดได้เฉพาะผู้บริหาร", 403);
  const today = bangkokToday();
  const period = reportPeriod(Object.fromEntries(new URL(request.url).searchParams), today);
  const report = await loadCompany(supabase, period);
  const { received, refunded, spent, left } = moneyLines(report);
  const line = (section: string, name: string, { bkp = "", trv = "", now, prev = "" }: Partial<Pair> & { bkp?: string; trv?: string; now: string }, text: (value: string) => string = plainBaht) =>
    [csvCell(section), csvCell(name), ...[bkp, trv, now, prev].map(value => value === "" ? "" : text(value))];
  const plain = String;
  const receipts = receiptLines(report), asOf = `ใบแจ้งชำระที่ยังไม่ได้รับเงิน ณ ${reportDay(today)}`;
  return csvResponse([
    ["หัวข้อ", "รายการ", brandLabels.BAAN_KUNAPAP, brandLabels.TARAVILLE, `รวม ${period.label}`, period.prev.short].map(csvCell),
    line("เงินรับและค่าใช้จ่าย", "รับเงินจากลูกค้า", { ...received, bkp: receipts[0].cents, trv: receipts[1].cents }),
    line("เงินรับและค่าใช้จ่าย", "คืนเงินลูกค้า", refunded), line("เงินรับและค่าใช้จ่าย", "ค่าใช้จ่ายก่อสร้าง", spent),
    line("เงินรับและค่าใช้จ่าย", "เงินรับหักต้นทุนก่อสร้าง (ไม่ใช่กำไร)", left),
    ...(Object.keys(BILL_GROUPS) as BillGroup[]).flatMap(key => [line(asOf, `${BILL_GROUPS[key]} (ใบ)`, { now: String(report.open[key].count) }, plain), line(asOf, BILL_GROUPS[key], { now: report.open[key].cents })]),
    line("ใบเสร็จ", "ออกใบเสร็จแล้ว (ใบ)", { bkp: String(receipts[0].count), trv: String(receipts[1].count), now: String(receipts[0].count + receipts[1].count) }, plain),
    line("ใบเสร็จ", "ออกใบแจ้งชำระในช่วงเดียวกัน (ใบ)", { now: String(report.now.billed.count), prev: String(report.prev.billed.count) }, plain),
    line("ใบเสร็จ", "ออกใบแจ้งชำระในช่วงเดียวกัน", { now: report.now.billed.cents, prev: report.prev.billed.cents }),
    ...salesLines(report).map(row => line("งานขาย", row.label, row, row.isMoney ? plainBaht : plain)),
    ...report.now.people.flatMap(person => [
      line("ผลงานแต่ละคน", `${person.name} Lead ใหม่`, { now: String(person.leads) }, plain), line("ผลงานแต่ละคน", `${person.name} เปิดโครงการ`, { now: String(person.opened) }, plain),
      line("ผลงานแต่ละคน", `${person.name} เซ็นสัญญา`, { now: String(person.signed) }, plain), line("ผลงานแต่ละคน", `${person.name} มูลค่าที่เซ็น`, { now: person.signed_cents }), line("ผลงานแต่ละคน", `${person.name} เงินรับ`, { now: person.received_cents }),
    ]),
    ...costLines(report).map(row => line("ค่าใช้จ่ายก่อสร้าง", costGroupLabel[row.group], row)),
    line(`ค่าใช้จ่ายก่อสร้าง ณ ${reportDay(today)}`, "ยังรอจ่าย", { now: report.to_pay.cents }),
    ...siteLines(report).map(site => line("ค่าใช้จ่ายตามไซต์", projectName(site), site)),
  ], `company-report-${period.from}-${period.to}`);
}
