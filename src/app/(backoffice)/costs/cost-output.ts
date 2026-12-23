import { csvCell } from "@/lib/walkin/lead-csv";
import { satangToBaht } from "@/lib/stock/opening-input";
import { companyText, costGroupLabel, kindText, sumCents, thaiShortDate } from "@/lib/stock/cost-view";
import type { CostList, CostRow } from "@/lib/stock/costs";
import { rowEvidence } from "./cost-table";

/** Print and CSV keep the customer's sheet: these 12 headers in this order (ADR 0094). */
export const SHEET_HEADERS = ["บริษัท", "ประเภท", "โครงการ", "แปลงที่", "วันที่เบิก", "รหัส", "ค่าใช้จ่าย", "วันที่จ่าย", "จ่าย", "มีบิลภาษี", "รายละเอียด", "รวมทั้งหมด"] as const;
// shortcut: 5 reads of 1,000 rows, one after another. A longer list is exported year by year.
export const OUTPUT_LIMIT = 5000;

/** One row as the sheet writes it, without the amount. */
export const sheetCells = (row: CostRow) => [
  companyText(row.cost_company, row.cost_kind), kindText(row.cost_kind), row.site_name ?? row.project_code, row.plot_name ?? "", thaiShortDate(row.cost_date),
  row.account_code ?? "", row.category_label ?? costGroupLabel[row.cost_group], !row.is_paid ? "รอจ่าย" : row.paid_on ? thaiShortDate(row.paid_on) : "", row.payee ?? "", rowEvidence(row), row.detail ?? "",
];
export const outputTotal = (list: CostList) => sumCents(list.months.map(item => item.amount_cents));

const plainBaht = (cents: string) => cents.startsWith("-") ? `-${satangToBaht(cents.slice(1))}` : satangToBaht(cents);
/** With a BOM so Excel reads the Thai text. Amounts are plain numbers, so Excel can add them up. */
export function costCsv(list: CostList) {
  const lines = [SHEET_HEADERS.map(csvCell), ...list.rows.map(row => [...sheetCells(row).map(csvCell), plainBaht(row.amount_cents)]),
    ["รวม", ...Array<string>(SHEET_HEADERS.length - 2).fill(""), plainBaht(outputTotal(list))]];
  return `\uFEFF${lines.map(line => line.join(",")).join("\r\n")}\r\n`;
}
