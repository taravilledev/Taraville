# Company report: implementation plan

| Phase | Status | Not tested / waiting |
|---|---|---|
| 1. Numbers in the database (`sales_open_bills`, `sales_bill_report`, `company_report`) | ✅ | migration `20270112100000` is on the local database only |
| 2. Menu, tabs, ใบแจ้งชำระและใบเสร็จ | ✅ | – |
| 3. สรุปทั้งบริษัท | ✅ | – |
| 4. การเงินบ้านคุณภาพ and Lead inside the tabs | ✅ | the Lead report printed a blank page before this work; fixed here |
| 5. Print, CSV, phone | ✅ | a real phone, a real printer, the files opened in Excel |

Next: release. The migration goes to production before the code. Decision: ADR 0098. Office costs and salaries are not included.

## Where each number comes from

| Number | Counts | Date it belongs to |
|---|---|---|
| รับเงินจากลูกค้า, ออกใบเสร็จแล้ว | receipts in use, both brands; a replaced or cancelled receipt does not count | date the money was received |
| คืนเงินลูกค้า | refunds recorded as paid | date paid back |
| ค่าใช้จ่ายก่อสร้าง | every row of the ค่าใช้จ่าย page, waiting ones included | the row's date; stock counts when issued |
| ยังไม่ได้รับเงิน | what is left on every bill in use, one row per paper | always today |
| ออกใบแจ้งชำระในช่วงเดียวกัน | bills in use | date on the bill |
| เรื่องจากเว็บไซต์ | every enquiry | date sent |
| Lead ใหม่ | registered customers without trial data | date registered |
| เปิดโครงการ | sales projects | date opened |
| เซ็นสัญญา, มูลค่า | contracts recorded as signed, also when cancelled later | date recorded as signed |
| ส่งมอบบ้าน | projects with a handover date that are not cancelled | handover date |
| ปิดโครงการแล้ว, ยกเลิก | projects closed or cancelled | date the button was pressed |

A receipt that was cancelled and not issued again leaves both the receipt list and the money received. The guide on the page says so.

## Rules

- Executive only, checked in the page and again in every function.
- `/reports?by=month|quarter|year&at=YYYY-MM`, or `by=custom&from=&to=`. A custom period is compared with the same number of days before it. The chart shows the calendar year of the last day.
- `/reports/bills?show=receipts&brand=&q=` with the same period keys as `/reports`; no period means this month.
- Money leaves the database in satang as text. Sums are done in the database or with BigInt.
- Print uses the paper font: the summary on A4 portrait, the two lists on A4 landscape.
