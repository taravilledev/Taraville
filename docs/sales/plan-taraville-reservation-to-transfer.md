# Plan — Taraville reservation to transfer

Decision: ADR 0087 (internal). Each phase is its own PR.

Status is on the board: phase 1 #182, phase 2 #183, phase 3 #184, phase 4 #185.

Print pages wait for the company forms (phases 1 and 2). Order: 1 → 2 → 3; 4 can follow 1.

## Facts already confirmed — do not re-derive
- `private.sales_documents.kind` already allows `booking` (number prefix `B`) and nothing creates one.
- `sales_save_booking_summary` works in `draft` as well as `reserved`, so a summary before reservation needs no status change.
- `sales_confirm_reservation` only checks draft status, net price, an open Lead and an active plot.
- `sales_sign_property_contract` (newest: `20261103025305`) caps the booking credit but accepts zero booking money.
- A finished house is only free text: `sales_units.details.build_status`, copied into the case when it is created.
- `sales_invoices.instalment_id` is NOT NULL: every bill needs an instalment row.
- `sales_agreement_detail.is_settled` needs every active instalment billed and fully paid.
- `sales_amend_contract` makes the case price equal to the sum of active instalments, so extra charges must be left out of that sum.
- `sales_instalments` has unique `(contract_id, position)`, position 0–100.
- No function cancels an ordinary instalment invoice; only design invoices have one.
- `sales_close_case` cancels but keeps the reservation active; `sales_release_reservation` is the second step.
- A document's state is guarded by a trigger; payload changes after issue are refused.

## Phase 1 — Reservation
- Summary form: add `payment_method` (`cash` | `loan`) and store it in the summary payload. The mortgage amount shows for a loan.
- Reserve action: require the current summary, a booking amount above zero, and both document ticks. In one transaction create the `booking` document, hold the plot and set `reserved`.
- "Current summary" uses the same plot/price/no-unit-change test as contract signing; move that test into one helper used by both.
- Changing the plot, or saving a new summary while reserved, cancels the old `booking` document; a new one is required before the sale contract.
- `nextStep()` order for Taraville: price → summary → reserve → booking money → sale contract. `availableTasks()` must agree with it. The stage bar's two middle steps swap.
- Print page for kind `booking`, following the company form.

Done when: reserving without a summary or a tick is refused; success gives one numbered document and one held plot; two staff cannot reserve the same plot.

## Phase 2 — Sale contract
- `sales_sign_property_contract` also requires a current `booking` document and booking money received in full, net of refunds.
- Print the company form from case and summary data before signing; the signed file is then uploaded as today.
- The task stays hidden, with the reason shown, until booking money is confirmed.

Done when: zero or part booking money is refused through the API as well as hidden in the UI.

## Phase 3 — Down payments and transfer day
- `sales_units.is_finished boolean not null default false`, set on the plot form and shown on the case page. The free-text note stays.
- `sales_record_handover` refuses a transfer or handover date while the plot is unfinished.
- Add-down-payment action (`contract.amend`): move the balance row one position later, insert the new row before it, reduce the balance by the same amount. Refuse if the balance is already billed or too small.
- `sales_instalments.charge_kind` (`house` | `transfer`), default `house`. Transfer fee and meters become `transfer` rows; leave those rows out of the contract sum in `sales_amend_contract`, and out of house income in reports. Review every reader of `sales_instalments`, including `executive_dashboard_overview`, `sales_work_queue` and `moneySummary()`.
- Transfer-day action: take the fee, meters and a signed freebies difference; change the balance row by the difference; create the charge rows and a `settlement` document (new kind and prefix). Refuse once any of these rows is billed.
- Over-loan tax (2026-12-22): when the loan is above the real purchase price the buyer pays 4.3% of the excess, as its own `transfer` row. Staff enters the excess, the form works out the tax and Staff may type over it. The house price does not change. The base is the excess only, not the full declared price.
- Amount due = unpaid house rows + unpaid transfer rows. Example: 3,000,000 − 200,000 + 30,000 + 10,000 = 2,840,000.

Check: one script for the arithmetic and refusals (positive, negative and zero difference; balance already billed; unfinished plot; price unchanged by fees).

## Phase 4 — Cancellation
- `sales_close_case` for Taraville also sets `released_at` on the reservation in the same transaction, using the same reason. Refuse once a transfer date is recorded.
- Reason and refund / no refund drive the retained amount; print the cancellation document, then upload the signed copy.
- Keep `sales_release_reservation` for cases already cancelled with a held plot.

Done when: one action cancels the case and the plot can be reserved again; an approved refund can still be paid afterwards.

## Checks for every phase
- Local database first, then the real action through the browser as sale and executive.
- Baan Kunapap cases unchanged: run its existing contract and money checks.
- A production migration needs its own approval.

## Left out
- Uploading ID documents; automatic reservation expiry; automatic monthly bills.

## Follow-up — Down-payment plan (ADR 0090)
- Migration `20261229100000_taraville_down_plan.sql`; checks: `scripts/taraville-down-plan.check.mts`, `src/lib/sales/down-plan.check.mts`.
- One receipt spreads over the oldest unpaid down payments (`sales_prepare_payment` with `is_down`). The split happens on confirmation.
- `sales_merge_down_payments` / `sales_restore_down_payments` (executive) move unpaid down payments into the balance and back while the balance and transfer rows are unbilled.
- Late instalments only warn. The house price never changes.
- `20261230110000_taraville_booking_needs_no_bill.sql` must run after it: a row with nothing left to pay counts as paid without an invoice, so the booking row no longer blocks the next step.
