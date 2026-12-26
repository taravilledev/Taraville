// node src/lib/reports/model.check.mts — the period of the report and the grouping of bills.
import assert from "node:assert/strict";
// @ts-expect-error Node runs this check directly.
import { billGroup, chartTicks, companyReportSchema, dueText, findPapers, modeQuery, moneyLines, owed, paidPart, reportPeriod, salesLines, siteLines, type OpenBill } from "./model.ts";

const today = "2026-12-26";
const month = reportPeriod({}, today);
assert.deepEqual([month.from, month.to, month.prev.from, month.prev.to], ["2026-12-01", "2026-12-31", "2026-11-01", "2026-11-30"]);
assert.deepEqual([month.label, month.short, month.prev.short, month.isRunning], ["ธันวาคม 2569", "ธ.ค. 2569", "พ.ย. 2569", true]);
assert.deepEqual([month.query, month.back, month.forward], ["by=month&at=2026-12", "by=month&at=2026-11", undefined], "no link to a month that has not started");

const january = reportPeriod({ by: "month", at: "2026-01" }, today);
assert.deepEqual([january.prev.from, january.prev.to, january.forward, january.isRunning], ["2025-12-01", "2025-12-31", "by=month&at=2026-02", false], "across the new year");
const february = reportPeriod({ by: "month", at: "2028-02" }, "2028-03-01");
assert.equal(february.to, "2028-02-29", "leap year");
assert.equal(reportPeriod({ by: "month", at: "2026-11" }, "2026-11-30").isRunning, false, "the last day of a month is a whole month");

const quarter = reportPeriod({ by: "quarter", at: "2026-02" }, today);
assert.deepEqual([quarter.from, quarter.to, quarter.prev.from, quarter.prev.to, quarter.label, quarter.prev.short],
  ["2026-01-01", "2026-03-31", "2025-10-01", "2025-12-31", "ไตรมาส 1 ปี 2569", "ไตรมาส 4/2568"]);
const year = reportPeriod({ by: "year", at: "2025-07" }, today);
assert.deepEqual([year.from, year.to, year.prev.from, year.forward, year.label], ["2025-01-01", "2025-12-31", "2024-01-01", "by=year&at=2026-01", "ปี 2568"]);

const custom = reportPeriod({ by: "custom", from: "2026-12-10", to: "2026-12-01" }, today);
assert.deepEqual([custom.from, custom.to, custom.prev.from, custom.prev.to, custom.prev.short, custom.back], ["2026-12-01", "2026-12-10", "2026-11-21", "2026-11-30", "10 วันก่อนหน้า", undefined],
  "swapped days are put right, and the same number of days before is compared");
for (const raw of [{ by: "custom", from: "2026-02-31", to: "2026-03-01" }, { by: "custom", from: "2026-02-01" }, { at: "2026-13" }, { at: ["2026-01", "2026-02"] }, { by: "week" }])
  assert.equal(reportPeriod(raw, today).query, "by=month&at=2026-12", JSON.stringify(raw));
assert.equal(modeQuery(month, "custom", today), "by=custom&from=2026-12-01&to=2026-12-26", "a running month becomes the days so far");
assert.equal(modeQuery(year, "month", today), "by=month&at=2025-12");
assert.equal(modeQuery(reportPeriod({ by: "year" }, today), "quarter", today), "by=quarter&at=2026-12", "a running year opens the quarter of today");

const bill = (patch: Partial<OpenBill>): OpenBill => ({ document_id: "d", number: "TRV-I69-0001", case_id: "c", code: "TRV-S69-0001", brand: "TARAVILLE", customer: "ลูกค้า ตัวอย่าง", label: "เงินดาวน์ งวดที่ 2",
  issued_on: today, due_date: today, billed_cents: "10000", outstanding_cents: "6000", waiting_cents: "0", ...patch });
assert.deepEqual(["2026-12-25", "2026-12-26", "2027-01-02", "2027-01-03"].map(due_date => billGroup(bill({ due_date }), today)), ["late", "soon", "soon", "later"]);
assert.deepEqual(["2026-12-06", "2026-12-26", "2027-01-15"].map(due_date => dueText(bill({ due_date }), today)), ["เกิน 20 วัน", "ครบวันนี้", "อีก 20 วัน"]);
assert.equal(paidPart(bill({})), "4000");
assert.equal(owed([bill({}), bill({ outstanding_cents: "9007199254740993" })]), "9007199254746993", "no rounding");
const rows = [bill({}), bill({ number: "BKP-I69-0002", code: "BKP-69-002", label: "งวดที่ 1" })];
assert.deepEqual(["", "bkp", "งวดที่ ตัวอย่าง", "0001 bkp"].map(search => findPapers(rows, search).length), [2, 1, 2, 0]);

const empty = { refunded_cents: "0", billed: { count: 0, cents: "0" }, sales: {}, costs: {}, sites: [], people: [] };
const pile = { count: 0, cents: "0" };
const site = { id: "s1", code: "TRV-1", site_name: "ไซต์หนึ่ง", cost_kind: null, cents: "500" };
const report = companyReportSchema.parse({ open: { late: pile, soon: pile, later: pile }, to_pay: pile, months: [],
  now: { ...empty, refunded_cents: "300", sales: { signed: { TARAVILLE: "1" }, received_cents: { TARAVILLE: "1000", BAAN_KUNAPAP: "500" } }, costs: { labour: "2000", other: "-100" }, sites: [site] },
  prev: { ...empty, sales: { signed: { BAAN_KUNAPAP: "2" } }, sites: [{ ...site, cents: "90" }, { ...site, id: "s2", cents: "9000" }] } });
assert.deepEqual(moneyLines(report), { received: { now: "1500", prev: "0" }, refunded: { now: "300", prev: "0" }, spent: { now: "1900", prev: "0" }, left: { now: "-700", prev: "0" } }, "refunds and costs are taken off, a discount lowers the costs");
assert.deepEqual(salesLines(report).find(line => line.key === "signed"), { key: "signed", label: "เซ็นสัญญา", isMoney: false, bkp: "0", trv: "1", now: "1", prev: "2" });
assert.deepEqual(siteLines(report).map(line => [line.id, line.now, line.prev]), [["s1", "500", "90"], ["s2", "0", "9000"]], "a site with no cost now still shows what it cost before");
const month1 = (received: string, spent = "0") => [{ month: "2026-01", received_cents: received, spent_cents: spent }];
assert.deepEqual([chartTicks(month1("188300000")), chartTicks(month1("0", "9000")), chartTicks(month1("0"))], [[0, 500000, 1000000, 1500000, 2000000], [0, 25, 50, 75, 100], []]);
console.log("reports ok");
