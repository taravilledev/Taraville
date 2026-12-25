export const BILL_TABS = [["confirmed", "ยืนยันแล้ว"], ["draft", "ร่าง"], ["reversed", "ยกเลิกแล้ว"], ["all", "ทั้งหมด"]] as const;
export type BillTab = (typeof BILL_TABS)[number][0];
export const billTab = (status: string | undefined): BillTab => BILL_TABS.find(([value]) => value === status)?.[0] ?? "confirmed";

/** Where a bill's goods go: the warehouse line count, then each site by name (code when the name is unknown). */
export const destinations = (bill: { warehouse_line_count: number; project_codes: string[] }, names: Map<string, string>) =>
  [bill.warehouse_line_count > 0 ? `คลัง ${bill.warehouse_line_count} รายการ` : null, ...bill.project_codes.map(code => names.get(code) ?? code)].filter(Boolean).join(" · ") || "-";
