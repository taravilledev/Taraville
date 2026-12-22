# Plan — Taraville collects money with or without an invoice

Decision: ADR 0091 (internal).
Status is on the board. Each phase is its own PR, except phase 0. BAAN_KUNAPAP must behave the same after every phase.

## Facts already confirmed — do not re-derive
- After phase 0: a `sales_invoices` row may have no document. The app's `invoice_id` is null for such a row, but `balance` is present. The facts below describe the state before it.
- `private.sales_allocations.invoice_id` is NOT NULL: contract money is always held against a `sales_invoices` row. Booking money is counted by payment kind and has no allocation.
- `sales_invoices` has `document_id` NOT NULL and UNIQUE, `due_date` NOT NULL, and one active row per instalment.
- `sales_invoice_totals` inner-joins the document, so a row without one returns null today.
- Numbers come from `sales_new_document`, so a row without a document uses no number.
- `sales_payment_requests` has a check tying `kind='instalment'` to `invoice_id` or `is_down`.
- `sales_correct_payment` and `sales_correct_payment_before_design_billing` both write allocations.
- The dashboard's due list reads `sales_invoices.due_date`; a null date never shows as overdue.
- Stage cards already exist with anchors `#summary`, `#booking`, `#sale-contract`. The next-step box is the only primary action.

## Phase 0 — No silent invoices (part of the down-payment PR, before any release)
- Make `document_id` and `due_date` nullable; `sales_invoice_totals` left-joins the document and treats a missing one as open.
- `sales_allocate_down` opens a row without a document instead of issuing one.
- Issuing an invoice for a row that already took money attaches the document to that row and asks for the remainder.
- Merge, restore, amend, close and correct must accept a row without a document.

Built in `20261230120000_invoice_paper_optional.sql`; applied to local only.

Done when: receiving down money creates one receipt and no invoice number; `taraville-down-plan`, `transfer-day`, `cancellation` and `sales-money` checks pass.

## Phase 1 — Receive without an invoice, and cancel one
- A payment for one instalment without an invoice names the instalment (`instalment_id`); the server opens its `sales_invoices` row without a document. Down payments keep `is_down`. The collection point is not needed until one payment spreads over the transfer-day rows (phase 2).
- Add `sales_cancel_invoice` for Taraville: refused once money is allocated or pending. Money received before the invoice was issued stays on the row and does not block the cancel.
- Add a receive action that prepares and confirms in one transaction when the user holds `financial.prepare`, `financial.confirm` and `receipt.issue`; otherwise it only prepares.

Built in `20261231100000_taraville_receive_without_invoice.sql`; applied to local only. Check: `scripts/taraville-receive-without-invoice.check.mts`.

Done when: contract-day money can be received with no invoice; a user without confirm rights still lands in the pending list; cancelling an invoice with money is refused through the API.

## Phase 2 — Booking invoice and one transfer-day invoice
- Booking invoice: an `invoice` document with the collection point in its payload and no `sales_invoices` row. Paid state comes from booking money received. Replacing or cancelling the reservation contract cancels it.
- Add open booking invoices to the dashboard's due list.
- Transfer-day invoice: one document shared by the balance and transfer rows. Drop the UNIQUE on `document_id`. The paper lists each row.
- Replace `is_down` on payment requests with the collection point (`down` | `transfer`), spreading over that point's rows in order. If `is_down` has reached production by then, add a migration instead of changing its own.
- Short transfer-day payment: the receiver picks "ค่าบ้านก่อน" (default) or "ค่าใช้จ่ายวันโอนก่อน". Store the choice on the payment request, show it on the confirm step, and list what was paid on the receipt. Ask only when the amount is less than what is due; the server requires the choice then.

Done when: every point can issue one invoice; transfer day prints one paper whose total equals its rows; house income in reports excludes transfer charges; a 1,830,000 payment against 1,865,000 leaves 35,000 owed on the charges or on the house, as chosen.

Built in `20270101100000_taraville_booking_and_transfer_invoice.sql`; applied to local only. Check: `scripts/taraville-collection-points.check.mts`.
- `is_down` stays and `is_transfer` joins it, with a check that a contract payment names exactly one target. Replacing `is_down` would have touched every down-payment function for no change in behaviour.
- `sales_cancel_invoice` now takes the document, because one paper may cover several rows or none.
- One paper is one line in the dashboard's due list, however many rows it covers.
- A corrected transfer-day receipt with no stored choice is spread house first.

## Phase 3 — Screens
- Rename the tab to "การเงิน", take it out of the numbered stages, and name stage 5 "ผ่อนดาวน์". Update `case-progress.ts`, `case-navigation.ts`, `project-table.tsx`, `document-chrome.tsx`.
- One collect box component: amount, state, issue, receive. Used in the money tab for all four points and in each stage card for its own.
- "รอลูกค้าจ่าย" box per open invoice: number, due date, remaining, receive, open paper, cancel.
- Keep evidence upload, the document preview and the down-payment plan panel.

Built on `src/lib/sales/collection-points.ts` (the four points) and `collect-box.tsx`. `20270101110000_taraville_invoice_due_date.sql` adds the invoice due date to the sale's instalments; applied to local only. Check: `src/lib/sales/collection-points.check.mts`.

- A sale stays on the stage whose money is owed: สัญญาจอง until the booking is paid, สัญญาจะซื้อจะขาย until contract-day money is in.
- On a phone the การเงิน tab comes first in the bar, so it shows without scrolling sideways.

Done when: each point can be collected from its stage card and from the money tab with the same result, on desktop and phone width.

## Not in this plan
BAAN_KUNAPAP screens, online payment, reminders to customers.
