# TV-1: Billing note for extra work (ใบวางบิลงานเพิ่ม), round one

Spec for Claude Code on the owner's machine. Written 2026-12-30 against `dev` at `5e89cf4` (v0.23.2). Paths and line-level facts were read from that commit; nothing was run. Re-open each file before editing.

Read first: `AGENTS.md`, `docs/agent-guide.md`, `docs/ui/design-system.md` (§2, §8). Talk to the owner in Thai. UI copy in this spec is Thai on purpose: use it as written.

**Public repository.** The client's sample form holds real names, phone numbers and bank accounts. None of it may appear in code, migrations, fixtures, checks, screenshots, commits or the PR. Use made-up data (`คุณสมชาย ตัวอย่าง`, `000-000-0000`, `000-0-00000-1`). Bank accounts live in company settings only.

## 1. Goal

Quality House (BKP, `BAAN_KUNAPAP`) bills customers for work outside the contract (fence, carport roof) on its own form, `ใบวางบิล / Billing Note`. Staff must be able to issue, print and cancel it from the project page.

**In scope:** issue, print, cancel; the card with its empty and blocked states; payment accounts in company settings; continuing the company's number series.

**Out of scope, do not build:** receiving money or receipts for these notes; reports, `เงินของโครงการ`, dashboard or next-step integration; jobs with no project; Taraville; editing an issued note; bank logos.

`ใบแจ้งชำระ` (contract instalments, design fees) keeps its behaviour.

## 2. Decisions

| # | Decision | Source |
|---|---|---|
| 1 | A card in the project's `รับชำระ` tab, not a new tab or menu item | Owner |
| 2 | Round one = issue, print, cancel | Owner |
| 3 | Number continues the company's series. The system suggests the next number; staff may change it before issuing; a duplicate is refused | Owner |
| 4 | Allowed when the project is `contracted` or `completed` | Owner |
| 5 | Empty state, and blocked states that give the reason and a button to the place that fixes it | Owner |
| 6 | Issue and cancel use the existing right `billing.issue` (plus `financial.view`, which `sales_lock_case` already asks for) | Shown to owner, not objected to |
| 7 | An issued note is immutable. A mistake is cancelled with a reason and issued again; the old number is never reused | Shown to owner, not objected to |
| 8 | **Data model: new kind `billing_note` in `private.sales_documents`** | Owner, 2026-12-30 |

**Record decision 8 in an ADR** before the migration, with the options not chosen (highest number cited in tracked files is 0101; check the local `docs/adr/`):

- **Chosen: new `kind` in `private.sales_documents`.** Reuses immutability, cancel fields, snapshots, unique number, document page, print and library. Cost: `case_id` is required, so every note belongs to a project.
- **Not chosen: separate table.** `case_id` could be null, but numbering, immutability, cancel, read, print and library would all be built again.
- **Not chosen: extending `sales_invoices`.** It requires `instalment_id` and allows one active invoice per instalment; mixing would also pull these notes into the contract totals.

## 3. Confirmed facts, do not re-derive

- `BkpMoneySection` (`src/app/(backoffice)/sales/[id]/bkp-money-section.tsx`) renders pending payments, `FinanceCollection`, `เงินเข้าอื่นของโครงการ`, `ReceiptTable`, refunds, in that order.
- `src/lib/sales/tasks.ts` is the registry behind the buttons and the page guard. `issue-invoice` and `cancel-invoice` are the models to follow.
- `private.sales_documents`: `kind` check constraint last replaced in `20261220100000`; `number` unique across all kinds; `unique(case_id, kind, revision)`; the trigger `sales_guard_document` blocks changes after issue except the cancel fields.
- `private.sales_new_document` (latest in `20270110100000`) picks a prefix by kind and always calls `private.sales_number` (`BKP-I69-0001`). It cannot carry this series.
- `private.sales_document_detail` works for any kind. `private.sales_financial_detail` (latest in `20270106100000`) lists every document of the case with `payload->>'amount_cents'`, and returns `issuer` without accounts.
- `private.sales_issuer_settings` is executive-only, so staff cannot read accounts from it.
- `private.sales_save_issuer` (latest in `20270104100000`) whitelists input keys; `address_parts` shows the pattern "key absent keeps the saved value".
- `documentLibrary` drops unknown kinds, and `sales/documents/[id]/page.tsx` has an allowed-kind list. So v0.23.2 keeps working on the new database: the app can be rolled back, and existing notes are then hidden, not lost.
- Two checks fail if forgotten: `scripts/manual/check.mts` (every task name must be on a manual page) and `design-system.check.mts` (a new CSS module must be in `PRINT_MODULES` and use `var(--font-paper)`).
- `contractMoneyText` writes baht in Thai words. `parseMoney` / `formatMoney` are in `src/lib/sales/money.ts`. Staff have no phone column.

## 4. Database

One migration, timestamp after `20270114110000`. Write the file and apply it locally only; production is R0.

**4.1 `sales_issuers`.** Add `payment_accounts jsonb not null default '[]'` (array, at most 6, each `{bank, account_name, account_number}`, trimmed text, 1–100 / 1–200 / 1–40 characters) and `payment_contact text not null default ''` (at most 200).

- `sales_save_issuer`: accept both keys, validate, keep the saved value when a key is absent. Start from the live definition, not from an older migration.
- `sales_financial_detail`: add both to the `issuer` object.

**4.2 `sales_documents`.** Add `billing_note` to the kind constraint.

**4.3 `sales_next_billing_note(p_case_id uuid)`** returns `{ "year": "70", "next": 5 }`, or `"next": null` when that year has no note. `year` is the two-digit Buddhist year of today in Asia/Bangkok. `next` is the highest sequence of that year **including cancelled notes**, plus one. Requires `billing.issue` and `financial.view` on the case.

**4.4 `sales_issue_billing_note(p_case_id, p_version, p_input jsonb, p_request_id)`**, following `sales_issue_booking_invoice`: `sales_lock_case(p_case_id,'billing.issue')` → `sales_replay` → version check (`PT409 stale_case`) → validate → insert → `sales_touch_case` → `sales_remember`.

Refuse with:

| Code | When |
|---|---|
| `billing_note_unavailable` | brand is not BKP, or status is not `contracted` / `completed` |
| `issuer_configuration_required` (existing) | no issuer row |
| `billing_note_accounts_required` | issuer has no payment account |
| `invalid_billing_note` | input breaks the rules below |
| `billing_note_year_changed` | number's year is not the current Buddhist year (form left open over New Year) |
| `billing_note_number_taken` | number exists; also map the `unique_violation` of a race to this |

Input:

```jsonc
{
  "number": "INV70-0005",           // ^INV[0-9]{2}-[0-9]{4}$, sequence > 0
  "category": "รับสร้างบ้าน",         // 0-100
  "instalment_from": 1,             // optional integers 1-99, both or neither, from <= to
  "instalment_to": 2,
  "items": [                        // 1-20
    { "title": "หลังคาโรงรถ", "detail": "โครงเหล็ก มุงเมทัลชีท", "amount_cents": "4200000", "remark": "" }
  ],                                // title 1-200, detail 0-1000, amount > 0, remark 0-200
  "payment_condition": "ชำระ ณ วันที่ได้รับใบวางบิล",  // 1-300
  "seller_name": "", "seller_phone": ""              // 0-200, 0-40
}
```

The server computes the total; never trust one from the client. Insert directly into `sales_documents` instead of widening `sales_new_document`: that function serves every other paper, and a new parameter means dropping and recreating it.

- `state='issued'`, `document_date` = today in Bangkok, `revision` = max + 1 for the case and kind, `finalized_*` and `created_by` set.
- `payload` = validated input + `amount_cents` (total, text) + `biller_name` (staff name) + `is_synthetic` (same rule as `sales_new_document`; the document page requires it).
- `customer_snapshot` = the case's snapshot + `tax_id` from the signed contract, as invoices do.
- `issuer_snapshot` = the usual fields + `payment_accounts` + `payment_contact`, so later edits to settings never change an issued note.

**4.5 `sales_cancel_billing_note(p_document_id, p_version, p_reason, p_request_id)`**: `billing.issue`; kind must be `billing_note` and state `issued`, otherwise `billing_note_unavailable`; reason 1–1000 characters (`billing_note_cancel_reason_required`). Allowed in **every** project status, cancelled included. Same request-id and version handling.

Private functions with public `security invoker` wrappers, `revoke all` from `public, anon, authenticated`, then grant to `authenticated`, as neighbouring migrations do.

Before finishing, search the live definitions for reads of `sales_documents` with no kind filter and confirm none counts a billing note as money.

## 5. App

**5.1 Pure rules: `src/lib/sales/billing-note.ts` + `billing-note.check.mts`.** Input schema, total, number parse/format (`INV70-` + always 4 digits, as on the company's own notes), and `billingNoteReadiness({ status, isIssuerReady, accountCount })` returning all three requirements with `isDone`. The card and the task registry both read this one function.

**5.2 Tasks.** `issue-billing-note` (`ออกใบวางบิลงานเพิ่ม`) and `cancel-billing-note` (`ยกเลิกใบวางบิลงานเพิ่ม`, `row` = document id).

- Issue: BKP, `billing.issue`, `financial.view`, readiness complete.
- Cancel: BKP, both rights, one task per `issued` billing note, any status.
- Touch points: `tasks.ts`, `task-context.ts`, `taskReturnTab` (→ `money`), `task-view.tsx` (`views`, `hasPaperBody`), `task-header.tsx`, `saved-document.ts`.
- Not in `nextStep`, `documentSteps`, `collectionPoints` or `collectionRows`.

**5.3 Card: new `billing-note-card.tsx`** in `BkpMoneySection`, `id="billing-notes"`, after `FinanceCollection` and before `เงินเข้าอื่นของโครงการ`. Server component on `WorkCard`, `WorkTable`, `Status`.

- Title `ใบวางบิลงานเพิ่ม`. Note: `งานที่ลูกค้าจ้างเพิ่มนอกสัญญา ยังไม่บันทึกรับเงินในระบบ และไม่ขึ้นในรายงานค้างชำระ`.
- Columns: number with the first item (`หลังคาโรงรถ และอีก 1 รายการ`), date, amount, status, actions (`เปิดดูและพิมพ์`, `ยกเลิกใบ`). Status `ออกใบแล้ว`, tone `progress`. Not green: green would read as paid.
- Cancelled notes sit in a closed `<details>` `ใบที่ยกเลิก (n)`.
- `sales_financial_detail` has no item titles today. Add the note's first title and item count to its `documents` rows rather than one read per note.

States, first match wins. Existing notes stay listed and openable in all of them:

| State | Shows |
|---|---|
| Project cancelled | `โครงการนี้ยกเลิกแล้ว จึงออกใบใหม่ไม่ได้` / `ใบที่ออกแล้วยังเปิดดูและยกเลิกได้`. No button |
| No `billing.issue` | `บัญชีของคุณออกใบวางบิลไม่ได้` / `ต้องมีสิทธิ์ “ออกใบแจ้งชำระ” แจ้งผู้บริหารให้เปิดสิทธิ์ที่ ตั้งค่า > สิทธิ์พนักงาน` |
| Something missing | One amber box, `ยังออกใบไม่ได้ ขาดอีก {n} อย่าง`, listing **all three** requirements; done ones get a green tick |
| Ready, no note yet | `โครงการนี้ยังไม่มีใบวางบิลงานเพิ่ม` / `ใช้เมื่อลูกค้าจ้างงานนอกสัญญา เช่น รั้ว หรือหลังคาโรงรถ งวดตามสัญญาให้ใช้ใบแจ้งชำระด้านบน` + issue button |
| Ready, has notes | Table + issue button in the card head |

Requirements:

| Requirement | Reason when missing | Button |
|---|---|---|
| `ลงนามสัญญา` | `งานเพิ่มวางบิลได้หลังมีสัญญาหลักแล้ว` | `ไปที่สัญญา` → `?tab=contract` |
| `ข้อมูลบริษัทผู้ออกใบ` | `ยังไม่ได้ตั้งค่า` | Executive: `ไปตั้งค่าบริษัท`. Staff: no button, `ผู้บริหารเป็นคนตั้งค่า` + path |
| `บัญชีรับเงิน` | `ยังไม่ได้ใส่ ลูกค้าจะไม่รู้ว่าต้องโอนเข้าบัญชีไหน` | Executive: `ไปใส่บัญชีรับเงิน`. Staff: no button, `ผู้บริหารเป็นคนใส่ แจ้งให้เปิด ตั้งค่า > บริษัทผู้ออกเอกสาร > บ้านคุณภาพ` |

Never show a disabled issue button (design-system §8): it appears only when everything is ready.

**Way back.** Settings links go to `/sales/settings/issuers?brand=BAAN_KUNAPAP&case=<uuid>`. With a valid `case` uuid the page shows a link back to `/sales/<uuid>?tab=money#billing-notes`, and it must survive the save: `saveIssuer` redirects to a fixed address today, so pass the case id through its bound context. Accept only a uuid, never a path or URL.

**5.4 Issue page.** Full page on `PaperForm` / `PaperFrame`, filled in on the paper.

- Customer, company and account words open their own form over the paper (`loadBkpPanels`); the company and the accounts are for executives, anyone else is told who to ask. Saving one changes the company setting for every later note.
- The payment contact is a place on the paper, because it differs from note to note. It starts from the company setting, may be blank, and stays on that note only: migration `20270116100000_billing_note_contact.sql` keeps it in the note's `issuer_snapshot`, and a note sent without it takes the setting.
- Typed on the paper: sequence, category (default `รับสร้างบ้าน`), instalment range, items, payment condition (default above), seller name (default `customer_snapshot.salesperson`) and phone.
- `INV70-` is fixed text; only the digits are typed, prefilled from `sales_next_billing_note`. Side note: `เลขต่อไปในระบบคือ 0005 ถ้าใบที่ทำมือใช้เลขนี้ไปแล้ว ให้แก้เป็นเลขถัดไป`.
- First note of the system or of a year (`next` null): leave it blank, `ใส่เลขต่อจากใบล่าสุดที่บริษัทออกไว้ ใบต่อไประบบจะเสนอเลขให้เอง`. Do not assume the series restarts at 001.
- Add/remove items per §8 (add under the list, remove in the row, focus moves to the new row). Total and words update while typing.
- Blank required places are listed as chips that go to the place. Tick: `ตรวจเลขที่ รายการ และยอดเงินแล้ว`; any change clears it. Button: `ยืนยันออกใบวางบิล`.
- Duplicate number: keep everything typed, show `เลข INV70-0005 มีในระบบแล้ว ใบนี้ยังไม่ถูกออก` and a button `ใช้เลข 0006 แทน` with a freshly read next number.
- On success go to `?tab=money#billing-notes`, where the new row has `เปิดดูและพิมพ์`.

**5.5 Paper: `billing-note-paper.tsx`**, one component for form, saved document and print, A4 portrait. Order on the company's form:

1. Logo (`public/brand/baan-kunapap-logo.jpg`), company name, address, tax ID, phone. Boxed title at right: `ใบวางบิล` / `Billing Note`.
2. `เรียน / To` box: customer, address, tax ID, phone, category, `งวดที่ from - to`. Beside it: number and date (Buddhist year).
3. `ได้รับวางบิลจาก {company} ตามรายการต่อไปนี้`
4. Table: `ลำดับที่ / Item`, `รายการ`, `จำนวนเงินรวม / Total Amount`, `หมายเหตุ / Remark`. Each item has its detail on a line below, starting with `-`.
5. `เงื่อนไขการชำระเงิน (Payment Condition)` with the amount, then the total in words in brackets.
6. Seller name and phone; `ยอดรวมทั้งสิ้น (บาท) / Total (Baht)`.
7. `ช่องทางการชำระเงิน`: accounts in two columns, each in a box: bank name, account number large, account name. Bangkok Bank, Krungsri, SCB and KBank also get a cell in the bank's colour with its logo (`knownBanks`, `public/brand/banks`); any other bank is words only.
8. `ข้าพเจ้าได้รับใบวางบิลตามรายการข้างต้นเรียบร้อยแล้ว`. Left: customer signature, name, `วันที่รับใบวางบิล`, `กำหนดชำระ` (blank, filled by hand). Right: biller signature line, biller name, payment contact.

Repeat the table head when items run to a second page, and keep the signature block whole. A cancelled note prints its cancelled bar, as other papers do. The sample has a small grey code at the bottom right whose meaning is unknown; leave it out.

**5.6 Cancel page.** Follow `CancelInvoiceForm`: saved paper on the left, number, items and amount, reason, tick. That component's text says `ใบแจ้งชำระ`; make the noun a prop instead of copying the form. Effect text: `เลขเดิมเก็บไว้ในประวัติเป็น “ยกเลิก” และออกใบใหม่ได้`.

**5.7 Documents.** Add `billing_note` to the allowed kinds, `SavedPaper`, `backTarget` (`?tab=money#billing-notes`), and `documentLibrary` with title `ใบวางบิลงานเพิ่ม` in a group of its own, so it is never filtered together with `ใบแจ้งชำระ`.

**5.8 Settings.** A second card, `บัญชีรับเงิน`, on the BKP issuer page (not Taraville), with its own drawer: one account for each of the four banks (Bangkok Bank, Krungsri, SCB, KBank) and no other, as the owner decided on 2026-12-31, and `ติดต่อเรื่องการชำระเงิน`. A bank left blank is not printed; at least one is needed. The form and the server action hold this rule; the database still allows up to 6 of any bank, so another bank later needs no migration. Note: `พิมพ์บนใบวางบิลที่ออกหลังจากนี้`. `saveIssuer` reads a missing field as empty, so this form must re-send every company field it does not edit, contract text and approval included (see `PreservedFlags`), and the company form must not wipe the accounts.

**5.9 Wording elsewhere.**

- `reports/bills/page.tsx`: `ใบแจ้งชำระคือใบวางบิลที่ส่งให้ลูกค้า` is no longer true. Change to `ใบแจ้งชำระคือใบเรียกเก็บตามงวดและค่าออกแบบ ไม่รวมใบวางบิลงานเพิ่ม`. Update the comment in `src/lib/reports/model.ts`.
- `เงินเข้าอื่นของโครงการ`: add `ไม่ใช้กับใบวางบิลงานเพิ่ม เพราะยอดจะไปรวมกับเงินของสัญญา`.
- `action-feedback.ts`: `ออกใบวางบิลงานเพิ่มแล้ว`, `ยกเลิกใบวางบิลงานเพิ่มแล้ว`. `error-map.ts`: a Thai message for every new code.
- Manual: a section in `manual/src/content/docs/bkp/money.md` (both task names in its front matter) and the accounts in `setup.md`.

## 6. Order of work

1. Write the ADR for decision 8 (already decided, do not ask again).
2. Migration + SQL check → 3. pure rules + check → 4. settings card → 5. paper + document page → 6. issue and cancel → 7. card and its states → 8. wording, library, manual.

Branch from `origin/dev`. Commit, push, PR and any production step wait for the owner. PR title contains `TV-1`, no client names.

## 7. Acceptance

SQL check (`supabase/checks/billing-note.check.sql`, disposable local database):

- [ ] Issue works in `contracted` and `completed`; refused in `draft`, `reserved`, `cancelled`, for Taraville, without accounts, without `billing.issue`
- [ ] Duplicate refused, including the number of a cancelled note and two concurrent issues
- [ ] Same request id twice gives one note; stale version gives `PT409`
- [ ] Next number: null with no note, max + 1 otherwise, counts cancelled, separate per year
- [ ] Wrong year refused; total computed by the server; zero or negative amount refused
- [ ] Changing the accounts afterwards leaves an issued note unchanged
- [ ] Cancel works in every status, needs a reason, cannot run twice
- [ ] Saving company data without the new keys keeps the accounts, and the reverse
- [ ] Case totals, `/reports`, `/reports/bills` and `/summary` are identical before and after issuing a note

App:

- [ ] `tsc`, `eslint`, every `src/**/*.check.mts`, `scripts/manual/check.mts` pass
- [ ] Browser, executive and staff: every state in 5.3, each button lands where it says, and the way back works after saving settings
- [ ] Browser: first number, duplicate then `ใช้เลข … แทน` with typed data kept, missing places, leaving with unsaved input
- [ ] Print preview A4: 1 item, 2 items, 20 items, a long customer name, no tax ID, 1 and 6 accounts
- [ ] 375px: no sideways scroll

Ask the owner before browser testing (agent-guide §4), and name every layer that was not tested.

## 8. Open, does not block

- Whether jobs exist for customers with no project in the system. The client has not answered. Direction if they do: a short project type for stand-alone jobs, opened behind the scenes and exempt from the signed-contract requirement (decision 4), reusing this billing note as is. Not in round one; add no hooks for it now.
- The company's latest used number: staff type it on the first note.
- `document_date` is always today. If staff need to backdate, ask the owner first.
