# Design system v1

Status: decided by the owner on 2026-11-19 (ADR 0056, git-ignored; this file is the tracked copy). It changes the look and navigation only. Data, permissions, routes and business rules stay as they are. It builds on [plan-shadcn-migration](plan-shadcn-migration.md) (ADR 0031): Tailwind v4 + shadcn on Radix, tokens in `src/app/globals.css`, light only, `.dense` density under `pointer: fine`.

Visual reference: the Figma file "Untitled", Page 2 (`G8BAzX7STervFQjfrnsO5V`). It has Foundations, Components and three screens: Sale home, BKP project overview and iPad walk-in. Its text styles still use IBM Plex Sans Thai Looped; switch them to Noto Sans Thai.

## 1. Colour

| Token | Value | Use |
|---|---|---|
| bg/canvas | `#FAFAF9` | page background |
| bg/surface | `#FFFFFF` | cards, inputs |
| bg/subtle | `#F5F5F4` | table header, segmented control |
| border/default · strong · control | `#E7E5E4` · `#D6D3D1` · `#857E79` | dividers · emphasis · input borders |
| text/primary · secondary · muted | `#1C1917` · `#57534E` · `#78716C` | |
| primary · hover · subtle | `#1E3A5F` · `#162C49` · `#E9EEF5` | buttons, links, current step, active nav |
| cost-material · cost-other | `#B7791F` · `#A8A29E` | construction cost only: marks and bars for ค่าวัสดุ and อื่น ๆ (ค่าแรง uses primary). Never text, never a status; the group's name always stands beside the mark |
| warn | `#D97706` | the square beside ออกใบแจ้งชำระแล้ว ยังไม่ได้รับเงิน in the reports. A mark only, never text (use warn-ink) |
| spent | `#2F6FB5` | construction costs beside money received (success-ink) in the report chart and its bars. Never text; the name always stands beside the mark |

**Rules.**
- Primary marks things you can act on.
- Green means success and nothing else.
- Brand colours only identify a brand. They never theme the UI.

## 2. Status: five groups, app-wide

Every status in the app maps to one of these groups. No page picks its own colours.

| Group | Text / bg / solid | Statuses |
|---|---|---|
| Success | `#166534` / `#DCFCE7` / `#16A34A` | ชำระครบ, ยืนยันแล้ว, ลงนามแล้ว, ลูกค้ายอมรับแล้ว, จ่ายคืนแล้ว |
| Waiting on someone | `#92400E` / `#FEF3C7` / `#D97706` | รอยืนยัน, รอชำระ, รอลงนาม, รอลูกค้ายอมรับ, รออนุมัติ, รอตรวจรับ |
| Needs fixing | `#991B1B` / `#FEE2E2` / `#DC2626` | เกินกำหนด, ถูกบล็อก, ไม่อนุมัติ |
| In progress | primary / primary-subtle | current step, draft being edited, จองแล้ว |
| Finished / inactive | `#44403C` / `#F5F5F4` | not started, ยกเลิก, ถอน, ปิดรายการ |

## 3. Brand tag

The brand tag is a white tag with a 14px mark in the logo colours, followed by the brand name.

| Brand | Mark colours |
|---|---|
| BKP | navy `#303C54`, orange `#E49024`, red `#E4483C` |
| Taraville | green `#30B448`, orange `#F08424`, red-orange `#F05424` |

The values were sampled with `sharp` from the logo JPEGs in `docs/assets/brand/`. They are quantised to steps of 12, so each channel is accurate to about ±6. Code uses only `brand-bk` / `brand-bk-accent` and `brand-tv` / `brand-tv-accent`.

## 4. Typeface

**Noto Sans Thai** for everything.
- Google Fonts serves the thai, latin and latin-ext subsets, so it needs no Latin partner.
- Weights: 400, 500 and 600.
- It replaces Nunito + Sarabun in `src/app/walkin/app-fonts.ts`.

Target sizes for `pointer: fine` (size/line height in px):

| Style | Size / line height | Weight |
|---|---|---|
| KPI | 30/38 | 600 |
| H1 | 24/34 | 600 |
| H2 | 20/30 | 600 |
| H3 | 16/26 | 600 |
| Body | 14/22 | 400 |
| Body strong | 14/22 | 500 |
| Label | 13/20 | 500 |
| Caption | 12/18 | 400 |

Touch keeps body text at 16/26 and 44px controls. Under `pointer: fine`, controls stay 36px. Money columns use `tabular-nums`.

## 5. Shell and landing

- **Layout.** A left sidebar holds the group mark, the รับลูกค้า button, the menu and the account button at the bottom. The menu is a pure function, `navMenu` in `src/lib/nav.ts`.
- **One menu, two named groups. Every item opens its page directly**; there are no card pages in between.

| Group | Item | Page | Who sees it |
|---|---|---|---|
| – | ภาพรวม (Executive) / หน้าหลัก (Staff) | `/dashboard`, where everyone lands after login | everyone |
| – | รายงาน (four tabs: สรุปทั้งบริษัท, ใบแจ้งชำระและใบเสร็จ, การเงินบ้านคุณภาพ, Lead) | `/reports`; also `/reports/bills`, `/summary`, `/leads/report` | Executive |
| งานขาย | เรื่องจากเว็บไซต์ (with the count of new ones) | `/walkin/enquiries` | everyone |
| งานขาย | ลูกค้า (Lead) | `/leads` | everyone |
| งานขาย | โครงการ | `/sales` | everyone |
| งานขาย | รายงาน Lead | `/leads/report` | Staff; an Executive opens it as a tab of รายงาน |
| ก่อสร้าง | ไซต์ก่อสร้าง | `/stock/projects` | `view` |
| ก่อสร้าง | ค่าใช้จ่าย | `/costs` | `view` + `cost_view` |
| ก่อสร้าง | บิลซื้อ | `/stock/bills` | `view` + `cost_view` + `receive` |
| ก่อสร้าง | ของในคลัง | `/stock/on-hand` | `view` |
| ก่อสร้าง | สินค้าและผู้ขาย | `/stock/catalog` | `view` |
| bottom | ตั้งค่า | `/sales/settings/catalog` | everyone |
| bottom, same row | คู่มือ | `MANUAL_URL`, in a new tab | everyone |

- **Grants.** They come from `stock_access`; an Executive has all of them. A group with no item shows no heading. Hiding a link is extra: the RPC still refuses.
- **รับลูกค้า** is the main button above the menu. The arrow beside it opens บันทึกบิลซื้อ, บันทึกค่าใช้จ่าย and เบิกสินค้า, each only with its grant.
- **ตั้งค่า** has one tab bar for sales and stock settings. An Executive sees all five tabs. The menu does not check a person's tabs, because that needs `sales_bootstrap`, which loads every Lead and customer; `/sales/settings/catalog` sends on a person who may not open it.
- **Widths.** Full sidebar at ≥1180px. At 768–1179px a rail with a short name under each icon, without the arrow. Below 768px a bar at the bottom: หน้าแรก, ลูกค้า, รับลูกค้า, โครงการ, เมนู; เมนู opens the whole list.
- **Bottom bar.** Its height is `--bar-h`, which is 0 wherever the bar is not shown. A footer that sticks to the bottom of the page uses `bottom-(--bar-h)`. A page that fills in a document passes `isDocument` to `AppShell` and has no bar.
- **Way back.** A page in the menu has none. An inner page has one `<BackLink>` above its title with the name of the page it goes to: the menu item, or the page it was opened from when it sits deeper (a customer's edit form goes back to that customer).
- **Walk-in.** `/walkin` is a full-screen focus mode with no sidebar. Its ✕ warns about unsaved values.
- **Project list.** It lives at `/sales` for both roles, and `/dashboard` is the role home.
- **Unchanged:** routes and permissions.

## 6. Stage names (Work Stage)

| Brand | 1 | 2 | 3 | 4 | 5 | 6 |
|---|---|---|---|---|---|---|
| BKP | เปิดโครงการ | ออกแบบ | ใบเสนอราคา | สัญญา | รับชำระ | ส่งมอบบ้าน |
| Taraville | เปิดโครงการ | สรุปการจอง | สัญญาจอง | สัญญาจะซื้อจะขาย | ผ่อนดาวน์ | โอนและส่งมอบ |

- **Where the labels change:**
  - the task progress card and the overview strip (`src/lib/sales/bkp-workflow.ts`);
  - the `/summary` stage filter;
  - Lead cards and the executive table (`src/lib/sales/case-progress.ts`).
- **Design-fee collection** shows as a detail under ออกแบบ ("ค่าแบบ 2/3 งวด"). The "ทำคู่กันได้" card from Figma is deferred: choosing which task it offers is a business-rule decision.
- **v1 changes labels only.** The overview strip and `/summary` filter derive the current step one way, and the progress card, Lead cards and executive table derive it another. Unifying the two changes `/summary` results, so it is a separate owner decision. A check records where they disagree.
- **Unchanged:** the next-step priority and the tab names.

Glossary entry for `CONTEXT.md`. Insert it after **Work Queue**:

```markdown
**Work Stage** (staff UI label: ขั้น):
One of the six named phases of Customer Work, shown in the same words on every screen. Baan Kunapap: เปิดโครงการ · ออกแบบ · ใบเสนอราคา · สัญญา · รับชำระ · ส่งมอบบ้าน. Taraville: เปิดโครงการ · สรุปการจอง · สัญญาจอง · สัญญาจะซื้อจะขาย · ผ่อนดาวน์ · โอนและส่งมอบ. Collecting the design fee belongs to ออกแบบ and may run alongside ใบเสนอราคา; it is not a stage of its own. Chosen by the owner on 2026-11-19.
_Avoid_: รับลูกค้า, รับค่าแบบ, ออกแบบและรับค่าแบบ, กำหนดค่าออกแบบ, สัญญาและงวด, การเงิน (as stage names)
```

## 7. Decided in the planning round (2026-11-19)

- **Devices.** iPad for walk-in, desktop for back office, phone for quick actions.
- **Sidebar, walk-in, project list.** As in §5.
- **Sale home uses no new SQL or RPC.**
  - It shows counts from the Work Queue plus the count of the Sale's Leads still รับเข้า (from the existing view `walkin_leads_staged`).
  - It leaves out "ครบกำหนดใน 7 วัน" and money totals.
- **Print paper keeps Nunito + Sarabun exactly** (`--font-paper`). Only screens move to Noto Sans Thai.
- **Delivery.** Five PRs into `dev`, in this order: font → colour + status → stage names → shell → Sale home and `/sales`. See [plan-design-system-v1](plan-design-system-v1.md).

## 8. App-wide interaction rules (UX redesign, 2026-11-20)

Decided by the owner during the redesign grilling (ADR 0060, git-ignored). They apply to every new or touched screen. The screens are in [flow-to-be](flow-to-be.md).

**Stage indicator.**
- A stage always shows as a step-number badge plus a 5-segment track, everywhere: tables, cards, the Lead page and the project stage bar.
  - green = done, navy = current, grey = not reached;
  - completed shows as a green ✓ badge;
  - cancelled or closed shows as a grey × badge with a grey track.
- Colour is reserved for status. A stage never gets a colour of its own.

**Colour for problems** (refines §1–§2).
- The §2 status groups stay as they are, including the red **Needs fixing** pill (เกินกำหนด, ถูกบล็อก, ไม่อนุมัติ). Overdue money keeps red text.
- A **red button** is only for an irreversible action: cancel a project, withdraw survey consent and wipe the answers, delete.
- **Red text under a field** is only for an input error.
- **Notices and warnings are amber.** This covers advance blockers, "why you cannot do this yet", and stale or partial data. They are never red.
- Reversible actions are never red, for example close Lead, sign out, reopen.

**Say why, in advance.**
- Do not show a bare disabled button. Show the reason next to it, and when someone can fix it, a link to the place (ADR 0055).
- Do not hide actions in a "ตัวเลือก ▾" overflow menu. Each action sits where it belongs:
  - the owner is changed with a pencil next to the owner;
  - destructive or closing actions go in a bottom section;
  - history is a row link.

**Links.** Five styles, chosen by purpose:

| Style | Use |
|---|---|
| in-sentence underline | inside a sentence or a table cell: a plain `<Link>` with no class; `globals.css` colours and underlines it |
| continue button with › | the next step |
| row link with › | opens a document or another page from a card or a list: `<OpenLink>` (`src/components/open-link.tsx`), icon, name, number and date |
| short text link + icon | a secondary action |
| whole table row | open the record |

Opening something is a link; doing something (record, edit, issue, cancel) is a button, `buttonVariants({ variant: "outline", size: "auto" })` when it is not the page's main action. Nothing clickable may look like plain text: a link with no class gets the in-sentence style from `globals.css`, and `design-system.check.mts` keeps that rule in place.

**Icons.**
- Icons appear in the sidebar, stat cards, section headings on home and work-list pages, task-kind rows, `<OpenLink>` rows (paper = document, receipt = receipt, calendar = down-payment plan), and on actions as follows (owner, 2026-12-24). Every staff screen follows it (`IconButton`, `CloseButton` in `components/ui/icon-button.tsx`).
- Icon alone: close, open full screen, remove a row or file, search, previous/next, move up, show/hide password, clear a filter chip. Always with an accessible name, a `title` hint and a square target of `--control-h` (36px pointer, 44px touch).
- Icon with words: add, edit, attach, print, export, back, open the full page, cancel a record.
- A search form that also has other filters keeps the word beside the icon, because its button applies them all. A form with only a search box uses `<SearchButton>`.
- Shared parts: `<RemoveButton>`, `<SearchButton>`, `<PageStep>` (`ui/icon-button.tsx`) and `<BackLink>` (`components/back-link.tsx`). Never type an arrow, a plus or an × as text.
- Words only: saving or confirming a form, anything that moves money, and the final step of an irreversible action. Customer-facing pages keep words.
- One meaning = one icon across the app (X = close or clear only, removing is Trash2, ban = cancel a record, banknote = money in, clock = waiting, people = Leads, folder = projects, bars = report).
- A stat card puts its icon in a 28px tile. The tile is tinted by meaning; the card background stays white.

**Feedback.**
- **Toast** (Sonner, already mounted top-right and fed by `?feedback=`): only for a completed action with nothing left to do.
- **Errors** stay inline.
- **A result that needs a next step** stays as an in-page bar with that action.
- **Confirm dialogs** only for data loss or irreversible actions.
- **Never `window.confirm`.** Use an in-app dialog. The browser's own `beforeunload` prompt on tab close or reload stays.

**Dropdowns.**
- Always the `NativeSelect` look: `appearance: none`, 12px left / 40px right padding, its own chevron 12px from the right edge, 40px tall, the label outside the box.
- No raw `<select>`.

**Tables.**
- **Shared pattern:**
  - sortable headers, a sticky header, ~48px rows, and the whole row clickable;
  - money right-aligned, `tabular-nums`, no wrap, 2 decimals;
  - `Status` for every pill;
  - filters apply automatically (search debounced 300ms, no "กรอง" button);
  - header buttons only for page actions, never repeating the sidebar.
- Below 768px a table becomes cards.
- **Tabs that split one table** sit on top of it in the same card (`DataTable tabs`, `tabLinksClass`), each with its number (`TabCount`). An empty tab keeps the tabs and says so in a row of the table.
- **Data-dense tables never scroll horizontally.** Combine related amounts into one cell (sub-lines) instead of adding columns. They switch to cards below **1024px** (`/summary`).

**Landing pages** (the page behind a menu item).
- Order: title with the main button at its right, what waits for a decision, filters, the list.
- A choice that filters without leaving the page is a round `ChipLink`, with a count when the number helps to choose. Tabs are only for splitting a table or a page.
- A list whose rows open something short uses `ListDetail`: the list and the picked record side by side, the record named in the address. On a narrow screen the record takes the place of the list, with a way back.
- `/dashboard` for an Executive starts with งานที่ต้องตาม: one line per kind of work, how many, and the one that has waited longest. The line opens the page where it is done. A line without work is not shown, and a line whose read failed is named in a notice.
- **Age of a task** shows only where the start date is stored. A step without one shows no age.

**Customer and project pages** (a page about one record).
- `DetailColumns`: the work on the left, facts on the right (`SideCard`, `SideRows`). Below 1024px the facts go under the work.
- Rare actions sit in one `HeaderMenu` at the title: จัดการโครงการ, เพิ่มเติม. The action that ends the work is last and red. An action that is blocked stays in the list as a line that says why; one that the person has no right to is not listed.
- A project has one tab per stage (`StageBar`), then การเงิน and เอกสาร. The band above it names the next step and holds the main button; other buttons on the page are outlined.
- A card of work is `WorkCard`, with `WorkFacts` for figures, `WorkTable` for rows and `WorkActions` for buttons.
- When a card moves to another tab, its old address keeps working (`movedCards`).

**Task tiers.**
- Paper and editor tasks are full pages (invoice, quotation, contract draft, contract lock, Lead edit).
- Short forms open in a right drawer, or a bottom sheet on mobile.
- A long form that should be seen whole (recording a payment) opens in a centred dialog with columns (`Drawer isWide`), still a bottom sheet on mobile.
- The record it creates opens in the same frame and the same titled sections (`wideDialogClass`, `Section`). A dialog rendered outside the app shell, such as an intercepted route, must carry `dense` itself, or it falls back to the full-size type and controls.
- Read-only lists that belong to a record also open in a drawer (evidence history).

**Documents on the paper** (ADR 0096). A document is filled in on the paper that prints; there is no form beside it and no preview after it. Every document that is filled in works this way. Taraville: booking summary, reservation contract, invoice, receipt, sale contract and transfer-day amount. BKP: quotation, construction contract, invoice and receipt, design fee included. Corrections, refunds and closing keep their fields beside the paper (see **A paper to look at**). Accepting money that is already recorded still shows the receipt to check, not to fill in. The parts are in `sales/[id]/tasks/`.
- **Frame** (`PaperFrame`): the paper on the left; on the right the blank places (`MissingPlaces`) and where the values came from (`ValueSources`), which scroll inside `PaperSide`, then, always in view on a computer, the reason it cannot go on and one main button (`PaperFinish`). Below 1024px the right side goes under the paper. None of it prints.
- **Every word is one of three kinds:**

| Kind | Looks like | Pressing it |
|---|---|---|
| typed here (`PaperInput`) | blue place | type |
| kept elsewhere (`PaperLink`) | blue text, solid line | opens the form that keeps it, over the page, at that field (`usePaperPanels`, `EditPanel`) |
| shut (`PaperShut`) | black text, dotted line as printed | says why it cannot change here and who can change it, with a link when a page does and this person may open it |

- **A blank follows the same rule** and is amber with a dashed line, unless it may stay blank. A blank that is shut keeps its dotted line. No blank is dead.
- After a save in a panel the words that changed turn green, the page stays where it was, and what was typed on the paper is kept.
- The reason a word is shut is the real one: a missing right names who has it; a thing that is not possible now says so.
- **One paper, one button** (`PaperForm`): a page that is typed, checked beside and sent once. The headline says the result in figures, the sentence under it says what sending does or what is still missing. The button stays pressable while something is missing and leads there; a tick still to come is grey, a real problem is amber.
- **A paper to look at** (`PaperForm` without `sources`, `PaperFrame isForm`): cancelling an invoice, correcting a receipt, amending or closing a contract, adding text to one. The paper on the left is only shown; the fields are on the right, which is wider, and come first below 1024px. The paper is the document being corrected until something is typed, then the document that will be issued, with the typed words in blue. A form that also opens in a drawer or a panel keeps its `ActionForm` and stands beside the same frame (`side-pages.tsx`). The fields are in `form-parts.tsx`; the file is `useProof`.
- **Side pages** (`Beside` in `side-pages.tsx`): refund, release, withdraw, change a plot, change a contact. Facts on the left, form on the right. Every one asks before typed words are left behind. On a Quality House project the short forms (money, design package, accept a quotation, sign or unlock a contract) open in a drawer, and `DrawerForm` asks before it closes; what is thrown away is gone when it opens again. A question is asked before a save starts, never inside `useTransition`: there its words do not show.
- **What a page will do to something else is said before the button**, in an amber `Notice` with the count, the amount and a link: closing a project rejects the payments that wait.
- **A new thing on a printed paper is a fact on the document**, written when it is issued. Never work it out from a date or from today's data, or old papers change.
- **Steps** (`PaperSteps`): numbered steps above a paper that takes more than one (print, then attach the signed copy; ask, decide, pay).
- **Saved documents** (`SavedPaper`): one component draws every saved document, on its own page and beside a form. A new kind of document is added there once.
- **Slots and words**: a paper takes `edit` (what is typed, by place) and `word` (what is kept elsewhere, by source). Without them it prints. Both are optional, so the saved document and the page share one component.
- **Panels**: `loadPaperPanels` gives the form behind each source, or the reason it is shut, for the person signed in. A page adds only what is special to it. A form that may change some words of a source and not the others says which (`only`); the others stay shut with their own reason.
- A panel closes when it saves. When its save brings the next form (`continues`), it stays open and the focus goes to the new title: a new quotation edition, then its acceptance.
- A long list typed on the paper (instalments, materials, clauses) has its add button under the list and a remove button in the row. The focus goes to the row that was added.
- A blue place is 16px on a touch screen; anything smaller makes an iPhone zoom in.
- A value that is only a dash is at least 44px wide, so that it can be pressed.
- A tick that says "checked" is taken away when what was checked changes. A tick that records something in hand, such as a copy of an ID card, stays.
- The paper component draws the same words on screen and in print. Screen-only marks are Tailwind classes on the words, never the paper's stylesheet.

**Access** (refines §5).
- Role-locked pages stay invisible: no menu entry, and a direct URL shows "ไม่พบหน้านี้".
- Grantable work (a capability, or being the owner) shows "ยังไม่มีสิทธิ์ทำงานนี้". It names what is needed and who grants it.

**Test data.** The UI has no synthetic-data or test-mode controls (ADR 0062).

**Menu labels** (replace §5). Two items are renamed:
- "การเงิน" → **"การเงินบ้านคุณภาพ"**, since ADR 0098 a tab of รายงาน; the printed report is "สรุปการเงินบ้านคุณภาพ".
- "รายงาน" → **"รายงาน Lead"** for Staff (an Executive's รายงาน is the page with four tabs); the printed title is "รายงาน Lead ประจำเดือน {เดือน}".
