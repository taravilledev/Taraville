# Grouped menu and documents on the paper: implementation plan

> **For the person or agent doing a phase:** one phase is one branch and one PR into `dev`. Do not commit, push, deploy or apply a migration without the owner's word. If a step needs a choice this plan does not make, stop and ask.

**Goal:** every staff page is one press away, and every document is typed on its own paper with earlier data already on it.

**Decisions:** ADR 0095 (menu) and ADR 0096 (documents). `docs/adr/` is git-ignored, so the rules that code must follow are repeated here.

**Design:** the approved canvas has two pages. Page 1 holds the menu, landing pages, customer and project pages, and the pages for corrections, refunds and closing. Page 2 holds the ten documents, before and after. The document pages on page 1 are superseded by page 2.

**Status:** on the GitHub project board, one issue per phase. This file keeps the details only.

## Order

| Phase | What | Database | Needs |
|---|---|---|---|
| 1 | Menu, names, way back | none | – |
| 2 | Shared paper parts, sale contract as first user | none | – |
| 3 | Taraville documents | one read-only RPC | 2 |
| 4 | BKP documents | none | 2 |
| 5 | Landing pages | none | 1 |
| 6 | Customer and project pages | none | 1 |
| 7 | Corrections, refunds, closing | none | 2 |
| 8 | The four decisions, and five things found in phase 7 | one migration, before the code | 4 |

Phases 1 and 2 touch different files and can run side by side. So can 3 and 4 after 2, and 5 and 6 after 1.

## Rules for every phase

- Next.js 16: read the matching guide in `node_modules/next/dist/docs/` before touching redirects, layouts or Server Actions.
- No new dependency. No new `*.module.css`. No raw palette colours (`src/lib/design-system.check.mts` enforces the last two).
- Files stay at 300 lines or fewer. No `any`, no dead code.
- Routes and permissions do not change. Hiding a button is extra; the RPC still refuses.
- **Printed output does not change.** Compare a printed page before and after for every document touched (`scripts/print-pages.ui.check.mts`).
- Copy is Thai. Code, identifiers and commits are English.
- A phase is done when it was used in a browser at desktop, tablet (768 to 1179 px) and phone width, as an executive and as staff, against the local or dev database.

## Confirmed facts: do not look these up again

**Menu**
- `navItems(role, access)` and `activeHref` in `src/lib/nav.ts` are pure and checked by `src/lib/nav.check.mts`. `AppShell` (`walkin/app-shell.tsx`) reads `stock_access` once for a staff user and passes the list to `AppSidebar` (`walkin/app-sidebar.tsx`).
- `/stock` is a card page. Its executive card for goods older than 14 days (`WorkQueueCard`) shows the same `stockWorkQueue` data as `StockQueueSection` on `/dashboard`.
- `BackLink` is used by 20 pages and components. Seven stock pages link back to `/stock`, and so do 12 uses of `ForbiddenNotice`.
- `/sales/settings` is a card page over three sections. `visibleSettings(workspace)` decides which ones a person may open.

**Documents**
- `ContractForm`, `EditPanel`, `PaperInput` and `PaperLink` in `sales/[id]/tasks/` already do what ADR 0096 asks, for the sale contract only. A form saves in place when it posts `stay`; `saveCase`, `saveIssuer`, the catalog actions, the booking summary, the reservation and the plot change already accept it.
- `TaravilleReceiptPaper` has an `edit` slot, so the paper on screen is the paper that prints. `ReceivePaper` and `InvoicePaper` use it and have no preview. `ReceiptPaper` (BKP) has no such slot.
- The separate preview (`isReview`) exists in three files: `quotation-editor.tsx`, `contract-wizard.tsx` and `payment-paper.tsx`. The last one also serves design-fee invoices and receipts.
- `customer_snapshot` holds name, phone, address, nickname, salesperson, `id_card_no`, `birth_date` and `address_parts`. `private.sales_save_case` refuses it once the case is past `reserved` (`signed_amendment_required`).
- An edit to a lead's name or phone already flows into its unsigned projects (migration `20270102110000`).
- `sales_property_contract_preview` refuses any case that is not `reserved`, so it cannot feed a reservation contract that has not been made yet.
- `stock_work_queue` answers executives only; `costProjects` needs `cost_view` and covers BKP only.
- The latest booking summary, as printed, is `reservation.last_summary`. It holds `booking_date`, `contract_date`, `down_date`, `down_count` and `mortgage_cents`.
- Only Taraville invoices can be cancelled, and only before money is received (`private.sales_can_cancel_invoice`). A BKP invoice issued by mistake has no way back, so its confirming tick matters.

## Phase 1: menu, names, way back

Files: `src/lib/nav.ts`, `src/lib/nav.check.mts`, `walkin/app-sidebar.tsx`, `walkin/app-shell.tsx`, `src/components/back-link.tsx`, `stock/page.tsx`, `sales/settings/page.tsx`, `sales/settings/settings-shell.tsx`, `stock/opening/page.tsx`, `stock/settings/page.tsx`, the pages that use `BackLink`, `docs/ui/design-system.md` §5.

- [x] `nav.ts`: return groups (`label`, `items`) in the order below, the quick jobs and the phone bar from one pure function. An item may list extra paths it owns, so `/stock/issue` and `/stock/slips` light up ของในคลัง, and `/stock/opening` and `/stock/settings` light up ตั้งค่า.

  | Group | Items |
  |---|---|
  | – | ภาพรวม or หน้าหลัก · การเงินบ้านคุณภาพ (executive) |
  | งานขาย | เรื่องจากเว็บไซต์ · ลูกค้า (Lead) · โครงการ · รายงาน Lead |
  | ก่อสร้าง | ไซต์ก่อสร้าง · ค่าใช้จ่าย · บิลซื้อ · ของในคลัง · สินค้าและผู้ขาย |
  | bottom | ตั้งค่า |

  Grants: ค่าใช้จ่าย needs `view` + `cost_view`; บิลซื้อ needs `view` + `receive` + `cost_view`; the rest of ก่อสร้าง needs `view`. An empty group shows no heading.
- [x] `nav.check.mts`: the lists for executive, staff with no grant, `view` only, and `view` + `cost_view` without `receive`; the owner of each inner path above.
- [x] Sidebar: รับลูกค้า as the main button on top, with an arrow that opens บันทึกบิลซื้อ (`/stock/bills/new`), บันทึกค่าใช้จ่าย (`/costs?drawer=record`) and เบิกสินค้า (`/stock/issue`), each only with its grant. No arrow when there are none.
- [x] Phone: a bottom bar with หน้าแรก, ลูกค้า, รับลูกค้า, โครงการ, เมนู. เมนู opens a full-screen list. Hide the bar in print, on the walk-in form and on document pages. Leave room for it under the page (`env(safe-area-inset-bottom)`).
- [x] `/stock` redirects to `/stock/on-hand`. `/sales/settings` redirects to the first section the person may open, and keeps today's notice when there is none.
- [x] A person without the stock grant who opens `/stock/on-hand` must get a way out that is not `/stock`, or they would go round in a circle. Point `ForbiddenNotice` on the stock pages to `/dashboard`.
- [x] Settings tabs: the three sections, then สต็อก (`/stock/settings`) and ยอดยกมา (`/stock/opening`) for executives. The two groups check rights in different ways (`salesBootstrap` and `requireStockStaff`): keep each page's own check, and share only the tab bar. Do not load `sales_bootstrap` for the two stock tabs: an executive sees all five.
- [x] Names in titles, metadata and empty states: ไซต์ก่อสร้าง, ของในคลัง, สินค้าและผู้ขาย. Do not touch ยอดคงเหลือ where it means money (money and transfer pages).
- [x] One way back: above the title of each inner page, the menu item's name as a link. Remove the other back links on those pages. Project task pages keep `TaskHeader`, which already names the stage they return to.
- [x] Move `WorkQueueCard` (goods older than 14 days, executive only) from `/stock` to the top of `/stock/on-hand`, so nothing is lost with the card page.

Done when: every page in the table is one press from any page on a computer; all old links still open; no page links to `/stock` or to the settings card page.

## Phase 2: shared paper parts

Files: `sales/[id]/tasks/contract-form.tsx`, `contract-places.tsx`, `contract-redo.tsx`, `contract-sign.tsx`, `property-contract-task.tsx`, `documents/[id]/contract-form-paper.tsx`, `src/lib/sales/contract-form.ts`, new `paper-frame.tsx` and `use-paper-panels.ts` beside them, `docs/ui/design-system.md` §8.

- [x] `use-paper-panels.ts`: move out of `ContractForm` what opens a panel, remembers the values before it, marks the changed ones green after the refresh and keeps the scroll position.
- [x] `contract-places.tsx`: add the third kind of word, *shut*. Pressing it shows one sentence (why, who) and, when a page makes the change, a link to it. Keyboard and screen reader work like `PaperLink`.
- [x] `paper-frame.tsx`: paper on the left; on the right the missing places, where the values came from, the reason it cannot go on, and one main button. Under 1024 px the right side goes below the paper. Nothing of it prints.
- [x] Move the sale contract into the frame. Its behaviour stays: two steps, `needs`, unsaved warning, print after save.
- [x] No dead blank on the sale contract. Witnesses and typist are already typed there. An empty signer name or company address part opens the company panel, and an empty land price per square wah or location part opens the project panel, or says who may fill it. The canvas shows the signer and the land price typed on the contract; keep them in their one home instead, because the reservation contract prints them too.

For the next phases: a page gives `usePaperPanels` the object its paper is drawn from, and a panel is either `{ title, note, form }` or `{ title, shut }`. `keptBlanks` lists the blanks of the sale contract that are kept elsewhere; it must name every such word its paper draws. `FillHint` and the field style `fill` are still in `receive-paper.tsx`; move them when that page enters the frame.

Done when: the sale contract passes the same walk as before (fill, print, change the price from the paper, redo the summary and the reservation, sign), and pressing each blank does something.

## Phase 3: Taraville documents

| Document | Today | Change |
|---|---|---|
| Invoice (`invoice-paper.tsx`) | on the paper | frame; shut words; booking invoice takes its due date from `last_summary.booking_date` when that day has not passed |
| Receipt (`receive-paper.tsx`) | on the paper | frame; shut words |
| Booking summary (`booking-summary-task.tsx`) | plain form | typed on `BookingSummaryPaper` through `edit` slots, like `TaravilleReceiptPaper` |
| Reservation contract (`ReserveTask` in `case-tasks.tsx`) | three ticks, no paper | the contract itself, every word pulled, the three ticks on the right |
| Transfer-day amount (`TransferAmountTask`) | plain form | typed on `SettlementPaper` through `edit` slots; the over-loan amount starts as `mortgage_cents` minus the price when that is above zero, and stays editable |

Which panel a pulled word opens:

| Words | Opens | Shut when |
|---|---|---|
| name, phone, address, ID card, birth date, salesperson | `CaseForm` with only those fields | the contract is signed |
| price, discount, house model, usable area | `CaseForm` with `priceFields` | the contract is signed; then an amendment |
| booking, contract-day and down money, dates, conditions, gifts | `BookingSummaryTask` | the contract is signed |
| plot | `ChangeUnitTask` | the project is still a draft: the plot was chosen when it opened |
| project name and address | `DevelopmentForm` | the person has no catalog right |
| company | `CompanyForm` | the person is not an executive |
| instalment and amount on an invoice | nothing | always; the way is an amendment |
| money received | nothing | always; the way is a receipt correction |

- [x] New read-only RPC `sales_booking_contract_preview(p_case_id)`: what the reservation contract would say now, for `draft` and `reserved` cases. It also answers before the first summary and when the summary is out of date (`facts`, `needs`), because the booking summary page reads its untyped half from the same call. Same shape and grants as `sales_property_contract_preview`, using `private.sales_property_facts`. Migration file, rollback note and a check in `scripts/taraville-reservation.check.mts`. The owner approves before it is applied to production.
- [x] A price or model change from the reservation contract makes the summary stale: block the main button and redo the summary in the same panel.
- [x] Extend `scripts/taraville-booking.ui.check.mts` and `scripts/taraville-transfer-day.ui.check.mts` to the new pages.
- [x] The customer's one-line address, printed on summaries and receipts, follows the split address printed on the contracts until it is typed by hand (`address-fields.tsx`). Still open: an address typed on the sale contract itself fills only the split one, because `sales_save_property_contract_form` keeps only that; it needs a migration.

Done when: a project goes from opening to the transfer day without typing a value twice, and every printed paper equals the one printed before this phase for the same data.

## Phase 4: BKP documents

| Document | Change |
|---|---|
| Invoice and receipt, design fee included (`payment-paper.tsx`) | give `ReceiptPaper` an `edit` slot and type on it; drop `isReview`; the confirming tick clears when anything on the paper changes; `PaymentPaperPreview` stays for `ConfirmPaymentTask` |
| Quotation (`quotation-editor.tsx`) | drop `isReview`; the problems now found by `review()` become the missing list on the right; the button stays บันทึกเป็นฉบับใหม่, and a tick confirms it |
| Construction contract (`contract-wizard.tsx`) | drop `isReview`; same missing list; pulled words as below |

- [x] Contract, pulled from the accepted quotation: house model, floors, rooms, area and price. Pressing one opens a short form that saves a new quotation edition, then the acceptance form (evidence and tick) in the same panel, then returns to the contract. Shut once the contract waits for signature: unlock it first.
- [x] Contract, shut: design fee already received (from receipts), with a link to the receipt correction.
- [x] New contract drafts start with the employer's ID card number from the customer record when there is one, and with the quotation's exclusions in the conditions annex. Both stay editable. A saved draft is never refilled.
- [x] Customer words on an invoice or receipt: open `CaseForm` while unsigned (design fee), shut after signing.
- [x] Locking, signing, unlocking and addenda keep their pages and drawers.
- [x] Both editors carry their own copy of the leave warning. `PaperForm` now takes `isDirty` and shows `UnsavedChangesGuard`, which covers the same cases; both copies are gone.
- [x] Update `src/lib/sales/quotation-paper.check.mts`, `contract-paper.check.mts`, `design-billing.check.mts` and `payment-paper.check.mts` where they expect the preview.

Notes for the later phases:

- The rules of both editors live outside the screen: `src/lib/sales/quotation-draft.ts` and `contract-draft.ts` hold what a new document starts from, what is sent, and what stops it from being saved. `quotation-edit.ts` and `contract-edit.ts` in `documents/[id]/` name the places a paper can be typed in.
- A panel normally closes when it saves. `continues` on a `Panel` names the one save after which it stays open because its next form takes over: here the new quotation edition, then its acceptance.
- `issueQuotation` and `acceptQuotation` stay on the page when they are called from a panel (`stay` in the form), and go to the quotation tab as before otherwise.
- An edition that was issued but not accepted changes nothing on the contract. Pressing the price again opens its acceptance, with a button to change the price once more.
- When the contract moves to another quotation, a value follows only while it still reads as the old quotation gave it. What was typed stays.
- The blue places are 16px on touch screens, so an iPhone does not zoom in when one is pressed.

Done when: a project goes from design fee to a paid instalment with no preview screen, and the printed papers are unchanged.

## Phase 5: landing pages

Each page is its own small PR. **What the design does not draw stays**: it was drawn with sample data and leaves out states, not features. The last column is the list to check before merging.

| Page | Change | Extra read | Must still be there |
|---|---|---|---|
| `/dashboard`, executive | one list งานที่ต้องตาม in three groups (money, sales, construction), oldest first with its age | pending receipts (`sales_work_queue`: it has the start date and both brands; `executiveSummary` is BKP only and reads every project's money), unpaid costs (`costList`), unclaimed enquiries (`webEnquiries`), draft bills (`stockBills`) | bills due in 7 days, load-error notice, the old `?attention` redirect |
| `/dashboard`, staff | not drawn: no change | – | everything |
| `/summary` | card order, one bar for received, billed and not billed, received in its own column | – | period, closeout chip, sorting, paging, CSV of chosen rows, cost breakdown, notes on unknown amounts |
| `/walkin/enquiries` | list with a detail pane, counts on both tabs | the other tab's list | open the Lead, duplicate status, `tel:` link, delete confirm, row errors |
| `/leads` | tab order open, project, closed, all; budget before owner; project column only where it says something | – | `RetentionReview`, pager, date sort, filter chips, CSV |
| `/sales` | stage as number, name and bar; project code under the customer; work chips for staff too | – | staff's own and all tabs, paging, the 100-row notice |
| `/leads/report` | one headline card in a sentence | – | staff's team notice and hidden owner column, sorting, print |
| `/stock/projects` | active and cancelled chips, company and type, a warning when they are missing, เพิ่มไซต์ on top, paid and waiting money | `costProjects`, only with `cost_view` | origin, readonly and no-permission notices |
| `/costs` | the split by site becomes a tab | – | sub-type chips, month filter, withheld tax, one-site view, the 2,000-row limit, `/costs/projects` link |
| `/stock/bills` | drafts of every month in a block on top, site names | `stockBills` without a month, `stockProjects` | opening-not-confirmed notice, duplicate-number warning |
| `/stock/on-hand` | issue button on top, lots in a side pane, counts for in stock and used up | second `stock_on_hand` call | pager, closed badge, cost hidden without `cost_view` |
| `/stock/catalog` | counts on the tabs | – | `/stock/catalog/legacy`, pager, executive-only tabs, product and supplier pages |
| Settings | website state on each development; cut-over and VAT on one tab | – | development detail, units, web content, inactive staff, contract text, opening draft and reversal |

- [x] A figure that needs a grant is not fetched without it, not only hidden.
- [x] On `/dashboard` the new reads run side by side, and one that fails hides its own rows only.
- [x] **Age of a task** (รอมา N วัน) shows only where a start date already exists: quotation, signature, pending receipt, refund, overdue bill, enquiry, unpaid cost (the date it was recorded for), draft bill, aged goods. No date is invented for other steps and no SQL is added for it.

Choices made while building:

- The table of bills due in 7 days stays under the task list on `/dashboard`.
- `/stock/bills` opens on confirmed bills, because drafts have their own block on top. That block reads the newest 500 bills.
- `/walkin/enquiries` reads the list once per tab: each read stops at the newest 200, so filtering one read could drop an old open enquiry.
- `/leads` shows the stage column only on ทั้งหมด. `/sales` shows the done and cancelled tabs only when they hold rows.
- The month on `/leads/report` stays a list between the two arrows, so any month is still one choice away.
- `src/components/data-table.tsx`: cards on a narrow screen now really drop the cell padding and border. This reaches every page that uses the table.

## Phase 6: customer and project pages

Files: `leads/[id]/page.tsx`, `customer-work.tsx`, `src/lib/sales/lead-work.ts`; `sales/[id]/page.tsx`, `case-header.tsx`, `stage-bar.tsx`, `stage-next-step.tsx`, `summary-sections.tsx`, `taraville-documents.tsx`, `src/lib/sales/case-navigation.ts`, `case-progress.ts`.

- [x] Customer page: cards in the order project, needs, contact, website. The project card shows its stage, next task, overdue money and house model. Owner, survey choice, history and closing move into เพิ่มเติม.
- [x] Customer page states that must survive: several projects, finished and cancelled projects, the half-open retry, a Lead closed by someone else, readonly.
- [x] Project page: the work on the left; money, customer, owner and house or plot on the right. จัดการโครงการ in the header holds the rare actions.
- [x] **Taraville gets one tab per stage**, plus การเงิน and เอกสาร. ADR 0065 let stages share tabs because no design existed; the canvas now has one. Split the cards of `taraville-documents.tsx` by stage. Old links (`?tab=documents#booking` and the other anchors in `stage-bar.tsx`) must land on the right tab.
- [x] BKP: a card for the construction site with money spent and a link to its costs, from `stockProjectCost`, only with `cost_view`.
- [x] Notices that must survive on the project page: stale task link, blocked step, missing contract prerequisite, no finance right, cancel project (executive), closeout, refunds, handover dates.
- [x] Update `case-layout.check.mts`, `case-progress.check.mts` and `tasks.check.mts` in `src/lib/sales/`.

Choices made while building:

- Tabs of a Taraville project: `overview`, `summary`, `booking`, `sale-contract`, `down`, `transfer`, `money`, `documents`. A project opens on the stage in progress, on the last stage when it is complete, and on `overview` when it is cancelled. `movedCards` in `src/lib/sales/case-navigation.ts` maps each old anchor to its tab; a task page returns to the stage its money belongs to (`taskTab` in `collection-points.ts`).
- The next-step band holds the main button. Buttons in tables and cards beside it are outlined, except the action of the card that is the step itself.
- เอกสาร starts with the papers in the order they are made (`document-steps.ts`), each with what it waits for. The canvas has this list; the ADRs do not mention it.
- A signed construction contract hides its four finished steps. The money filters of a BKP project stay, although the canvas does not draw them.
- The money card counts what was billed and is not paid as ค้างชำระ, and the late part of it in red. An amount the read does not carry shows "–", never zero.
- ปิด Lead is red in the menu as on the canvas, although closing can be undone.
- `scripts/taraville-booking.ui.check.mts`, `scripts/taraville-transfer-day.ui.check.mts` and `scripts/sales-foundation.check.mts` follow the new tabs. The last one still looked for a filter that phase 5 removed.

## Phase 7: corrections, refunds, closing

Design: the last row of canvas page 1 (addendum, amendment, cancelled invoice, receipt correction, refund, cancelled booking or contract, closing agreement). Files: `money-tasks.tsx`, `exception-tasks.tsx`, `contract-addendum-form.tsx`, `task-view.tsx`.

- [x] Same header and frame as the documents. The fields, rules and actions stay as they are.
- [x] The document being corrected shows on the left, readonly.
- [x] The shut words of phases 3 and 4 link to these pages, with the document already chosen.

Choices made while building:

- `SavedPaper` in `sales/documents/[id]/saved-paper.tsx` draws every saved document, for its own page and for these pages. The printed output is the same as before.
- The paper on the left is the document being corrected until something is typed, then the one that will be issued. An amendment and a closing agreement have no earlier paper of their own, so theirs is always the new one; the amendment links to the signed contract.
- The amendment prints what it printed before: reason, agreement and new total. The canvas draws the old and new amount of each instalment on the paper; here they are in the form. Printing them is a change of the document and needs the owner's word. The amounts are already stored with each amendment.
- An amendment lists the house instalments only. Transfer-day charges were listed too, and the database refused every amendment of a sale that had them.
- Receipt correction asks one question, wording or amount. The replacement is drawn as it is typed. A transfer-day receipt shows its rows with the new amount spread the way the server does it (`respreadTransfer`); when the receipt does not tell which side was cleared first, the form says the rows are worked out on saving.
- The addendum is written, printed and attached on one page. Its text is not stored between printing and attaching, as before.
- Refunds, withdrawing a payment, changing and releasing a plot use the forms that also open in drawers and panels, beside a card or the paper they are about. BKP refunds stay in their drawers.
- The word for money already received opens the receipt when only one can be corrected, and the money tab when there are several.

## Phase 8: the four decisions, and what phase 7 found

Answered on 2026-12-25, all as recommended (ADR 0096 decisions 9 to 12). One migration, `20270110100000_sales_paper_decisions.sql`; it goes to production before the code.

| What | Where |
|---|---|
| Address and phone change after signing, with a reason, for later papers | RPC `sales_change_customer_contact`; task `edit-contact`, also as the panel behind the two words on a paper (`Panel.only` keeps the other words of the customer shut) |
| Name, phone and address on a BKP quotation or contract go back to the project while unsigned | `sales_issue_quotation`, `sales_save_contract_draft` (marks the draft `customer_recorded`); prefill rule `latestOf`, draft rule `newerCustomer` in `paper-customer.ts` |
| Tick บ้านเดี่ยว, print the ID card number as the tax number | written on new documents by `sales_new_document`; `receipt-paper.tsx` |
| Warning when a project is closed while money waits | `close-form.tsx` |
| Cancel a BKP instalment invoice without money; one that earlier credit covers in full is settled and stays | `sales_can_cancel_invoice`; link in `finance-collection.ts` |
| Old and new instalments on the amendment paper | `payload.prints_schedule`; `scheduleChange` in `adjustment-draft.ts` |
| Addendum text kept from printing to attaching | `sales_addendum_draft`, `sales_keep_addendum_draft` |
| Leave question on every paper form, on refund, release, withdraw and change forms, and on every drawer of a BKP project; the Back button asks too where the browser lets a page hold it | `PaperForm`; `Beside` in `side-pages.tsx`; `DrawerForm` in `drawer-form.tsx`; `holdBack` in `unsaved-changes-guard.tsx` |
| A task page opened from a step names that step as its way back; one opened from the overview says "ภาพรวมโครงการ", and one from the money tab "การเงิน" | `task-view.tsx` |

New facts are written on the document when it is made and never worked out from its date, so papers already issued print as they did. The rules are checked over HTTP by `scripts/sales-paper-decisions.check.mts`.

## Risks

- **User manual:** its pictures and the names of three pages go out of date with phase 1. Retake them after the release.
- **People's habits:** three names change at once. Put the old and new names in the release note.
- **Customer write-back:** a quotation or draft records only what differs from the paper it replaces, unless its page began with the corrected record (`follows_customer`).
- **No preview:** the tick that clears on any change is the guard before a number is given. A BKP invoice without money can be cancelled since phase 8; one with money, or settled by earlier credit, cannot.
- **Phone keyboard:** the bottom bar and a paper with many inputs compete for a small screen. Test on a real phone before the release of phases 1 and 3.
