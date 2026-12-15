# Plan — Project cost and margin on `/summary`

Decisions: ADR 0085. Status: shipped in v0.14.0 on 2026-12-11 (PR #175); migration `20261216100000_executive_summary_cost.sql` is applied to prod.
Prod shows the cost column only once a project has cost, which needs the stock opening confirmed.
Still open: ask the accountant whether house prices include VAT.

## Facts already confirmed — do not re-derive
- `/summary` reads `sales_executive_summary(p_from, p_to)`; latest body is `20261117064718_executive_summary_project_tracking.sql`. Executive only, Baan Kunapap only.
- `summary-model.ts` `summaryReport()` builds `columns` and `amounts`; the list, print table and CSV are driven from them. Cards are listed separately in `summary-cards.tsx`.
- `private.stock_cost_rows`: `project_id`, `kind` (`material_stock` | `expense`), `pre_vat_cents`, `expense_category_id`. Reversal rows net to zero, so plain sums are right. A discount line is an `expense` row with no category.
- `private.sales_cases.project_id` is unique and links a case to its project; it may be null.
- `received_total` is net of refunds and ignores the date filter.

## Work
1. **Migration** (new file, after `20261215110000`)
   - `stock_expense_categories.is_labour boolean not null default false`; at most one true (partial unique index). Insert "ค่าแรง", or flag the row if that label exists.
   - `create or replace private.sales_executive_summary`: start from the latest body, add `'cost'`: null when the project has no cost rows, else `{material, labour, other}` as satang strings. `other` includes discounts.
   - Aggregate cost rows once in a CTE, not per case.
2. **Model** (`executive.ts`, `summary-model.ts`)
   - Parse `cost` as optional, so the app works before the migration is applied.
   - Print, CSV and the export dialog have separate columns. The on-screen list has one column, เงินรับหักต้นทุน, with a "ดูต้นทุน" breakdown.
   - Columns: วัสดุ, ค่าแรง, ค่าใช้จ่ายอื่น, เงินรับหักต้นทุน. Switch on: add "เงินรับก่อน VAT".
   - `vat=ex` in `summaryQuery().params`, so paging, sorting, print and CSV keep it.
   - Integer `bigint` maths, rounded half away from zero, works for negative net received.
   - Hide the new columns when no visible project has cost.
3. **UI**: the VAT switch in `summary-controls.tsx`, one margin card, "กำไรขั้นต้น" on completed rows, a line saying which VAT mode the figures use (screen, print, CSV).
4. **Checks**
   - `summary-model.check.mts`: 107.00 → 100.00; negative received; no cost → null; date filter leaves margin unchanged; `vat` survives links.
   - SQL check (`begin … rollback`): material, labour, other, a reversed bill, a project with none; non-executive refused.
   - Local browser: switch, sort, print, CSV, narrow screen.

## Out of scope
Taraville cost, staff access, a labour form, warehouse loss, per-project VAT.
