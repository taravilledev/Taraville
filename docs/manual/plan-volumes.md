# Staff manual: the other volumes

**Status:** written and checked 2026-12-27 (38 pages, 148 pictures, all scripts pass in order on an empty database); read by the owner. Owner's word 2026-12-27: write every volume first, then release together with the link in the menu.
**Read with:** [plan-publish.md](plan-publish.md). The finished stock volume (`manual/src/content/docs/stock/`, `scripts/manual/stock-*.mts`) is the model for wording, length and pictures.

## Contents

A task name in brackets is a key of `taskLabels` in `src/lib/sales/tasks.ts`. Every key belongs to at least one page: `scripts/manual/check.mts` fails when one is missing, so a new task cannot ship without its manual page.

### เริ่มต้นและลูกค้า — `start/` (both companies share these screens, so they are written once)

| Page | Covers |
| --- | --- |
| `index.md` เริ่มใช้งาน | sign in, forgot password, change password, the menu and who sees what |
| `walkin.md` รับลูกค้า | brand, contact, survey with consent, check and save |
| `leads.md` ลูกค้า (Lead) | list, tabs, filters, Lead page, edit, survey consent, owner, close and reopen, open a project |
| `reports.md` รายงาน | the four tabs for an Executive, the Lead report for Staff, print and CSV |
| `access.md` สิทธิ์พนักงาน | settings tab, the sales rights and what each one opens; the stock rights stay in `stock/access.md` |

### บ้านคุณภาพ — `bkp/`

| Page | Covers |
| --- | --- |
| `index.md` ภาพรวม | the six steps, who does what, where the next step shows |
| `setup.md` ตั้งค่าก่อนเริ่ม | company card, contract text, house models |
| `open.md` เปิดโครงการ | open from a Lead, sale data, house brief [edit-case, edit-contact] |
| `design.md` ค่าออกแบบ | [design, issue-design-invoice, prepare-design-payment, cancel-design-invoice] |
| `quotation.md` ใบเสนอราคา | [issue-quotation, accept-quotation] |
| `contract.md` สัญญา | [prepare-contract, edit-contract, lock-contract, unlock-contract, sign-contract, contract-addendum] |
| `money.md` รับชำระ | [issue-invoice, cancel-invoice, acceptance, prepare-payment, prepare-instalment, confirm-payment, withdraw-payment] |
| `handover.md` ส่งมอบและปิดโครงการ | [record-handover, complete-case] |
| `corrections.md` เมื่อต้องแก้หรือยกเลิก | [fix-receipt, amend, close, request-refund, decide-refund, pay-refund, assign] |

### ธาราวิลล์ — `taraville/`

| Page | Covers |
| --- | --- |
| `index.md` ภาพรวม | the six steps, who does what |
| `setup.md` ตั้งค่าก่อนเริ่ม | company card, standard clauses, developments, plots, house models, "บ้านสร้างเสร็จแล้ว" |
| `open.md` เปิดโครงการและเลือกแปลง | open from a Lead, pick a plot, price [edit-case, edit-contact] |
| `booking.md` จอง | [booking-summary, reserve, issue-booking-invoice] and receiving the booking money |
| `contract.md` สัญญาจะซื้อจะขาย | [sign-property-contract] |
| `down.md` ผ่อนดาวน์ | [receive-down-payment, add-down-payment, merge-down-payments, restore-down-payments] |
| `transfer.md` โอนและส่งมอบ | [transfer-amount, issue-transfer-invoice, receive-transfer-day, record-handover, complete-case] |
| `corrections.md` เมื่อต้องแก้หรือยกเลิก | [change-unit, close, release, fix-receipt, cancel-invoice, request-refund, decide-refund, pay-refund, assign] |

### หลังบ้านเว็บ — `website/`

| Page | Covers |
| --- | --- |
| `index.md` ภาพรวม | what the site shows, who may edit |
| `models.md` หน้าเว็บของแบบบ้าน | text, pictures, order, show and hide |
| `developments.md` หน้าเว็บของโครงการ | the same for a development |
| `enquiries.md` เรื่องจากเว็บไซต์ | what a visitor sends, answer, turn into a Lead, close |

## Rules for a page

1. The code and the screen decide, not the old Docs: their menus are from before v0.22.0. Use a Doc only to find a topic that would otherwise be missed.
2. Thai, plain and short, the same voice as the stock volume. One action per numbered line, button names in bold exactly as on the screen. Start with when to use the page and which right it needs. End with what to do when it goes wrong.
3. State limits that cannot be undone (issued number, closed project, withdrawn consent) before the button, not after.
4. A picture only where the reader would hunt for the button. Two to five per page, circled with `Camera.shot`.
5. Front matter: `title`, `description`, `sidebar.order`, `covers` (always with `src/lib/nav.ts`), `tasks` where the table above names any, `notLabels` for a bold word that is not on a screen.
6. Made-up data only: names end in "ตัวอย่าง", phone `0000000000`. Nothing about real customers, prices or accounts. The site is public.
7. One script per page, `scripts/manual/<volume>-<page>.mts`, pictures `<volume>-<page>-a.png` and on. It runs on an empty database after the scripts before it, and leaves what the next page needs. What a page only needs as a starting point goes through the RPCs the screens use, not through SQL.

## Done when

- `scripts/manual/check.mts` passes: pictures, labels, links and every task covered.
- Every script runs in the workflow's order on one empty database.
- Each volume is read against the code by someone who did not write it.
- The owner has read a private copy.
