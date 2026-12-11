# Plan — website lead capture (#131)

Decision: ADR 0083 (`docs/adr/0083-web-enquiries-inbox-before-leads.md`). Status lives on the project board, not here. Notice draft for owner review: `docs/walkin/web-privacy-notice-draft.md` (gitignored, like the walk-in drafts).

## Confirmed facts — do not re-derive
- `public.leads`: `owner_id`, `created_by`, `first_name`, `phone`, `brand` are NOT NULL; `name_title`, `last_name`, `line_id` default `''`; `survey` jsonb; `privacy_mode` default `real`; `last_contact_at`.
- `public.lead_privacy_events(lead_id, actor_id, request_id, kind initial|survey_choice|contact, survey_consent, notice_presented, followup_requested, notice_version, notice_snapshot, notice_hash, recorded_at)`. Check: `initial` needs `notice_presented` and `followup_requested` true.
- Lead creation: `private.walkin_create_lead_with_privacy(p_request_id, p_brand, p_contact, p_survey, p_owner, p_notice_version, p_notice_presented, p_followup_requested, p_survey_consent)`. Owner must be an active `sale`; a sale may only create for themself. It compares `p_notice_version` with `private.walkin_privacy_notice(p_brand)` (latest body `20261122090000_walkin_survey_sales_staff_is_owner.sql`). No duplicate-phone check exists.
- Live notice JSON: `docs/walkin/notices/walkin-live-2026-10-30.1.json` (imported by `src/lib/walkin/privacy.ts`); the DB holds the same text.
- Phone rule: `src/lib/walkin/phone.ts` (`PHONE_PATTERN`, `dialablePhone`).
- Site: `src/app/(site)/bkp/` — `layout.tsx`, `page.tsx`, `models/`, `_components/` (`site-header.tsx`, `contact-actions.tsx`, `mobile-contact-bar.tsx`, `site-footer.tsx`). Contact constants: `src/lib/walkin/bkp-contact.ts`. Site data uses cookie-less anon `fetch` to `/rest/v1/rpc/<name>` (ADR 0081 §5); no Tailwind/shadcn on the site.
- Back-office nav: `src/lib/nav.ts` (+ `nav.check.mts`). Walk-in UI: `src/app/(backoffice)/walkin/`.
- Local DB has no `pg_cron`; `pg_net` exists.

## Phases (one PR each)
1. **DB foundation** — migration:
   - `private.web_enquiries`:
     - columns: id, brand, full_name, phone, phone_digits (normalised), line_id, model_code, message (≤ 500), notice_version, notice_hash, notice_snapshot jsonb, submitted_at, ip_hash (nullable), status (`new` | `claimed` | `converted` | `duplicate`), handler_id, claimed_at, closed_by, closed_at, request_id unique, version
     - `lead_id references public.leads(id) on delete cascade`
     - check: `lead_id` is set exactly when status is `converted` or `duplicate`
   - Phone normalisation, one SQL helper used by the rate limit and the duplicate hint: digits only, leading `66` → `0`. The duplicate hint compares it with the same normalisation of `leads.phone`.
   - `private.web_enquiry_gate(hash)`: one row per environment, no grants.
   - `public.web_submit_enquiry(p_gate, p_brand, p_full_name, p_phone, p_line_id, p_model_code, p_message, p_notice_version, p_ip_hash, p_request_id)`, executable by `anon`:
     - checks the gate hash
     - re-validates fields; the model code must be a published BKP House Model or empty
     - accepts the current or previous web notice version and stores its snapshot
     - clears `ip_hash` older than 1 h, then enforces rate limits (`DECISION PENDING` on numbers; start with 3 per phone per 24 h and 10 per IP hash per hour)
     - idempotent by request id
   - Web notice in the DB: `private.web_privacy_notice(p_brand, p_version)` returns that version's snapshot (current and previous kept).
   - Walk-in Lead insert moves into one private helper used by both `walkin_create_lead_with_privacy` and convert. It takes the request id, payload hash, owner/creator rules, `survey.sales_staff` = owner name, `last_contact_at`, `walkin_validate_input` and the initial event. Same signature and behaviour for walk-in.
   - Staff RPCs. Every active staff member or executive may call them (ADR 0083 §6):
     - `web_enquiry_list`: inbox with the duplicate hint, a stale flag (`new`/`claimed` over 30 days from `coalesce(claimed_at, submitted_at)`) and a new count
     - `web_enquiry_claim(id, version)`
     - `web_enquiry_reassign(id, version, staff)`: executive only
     - `web_enquiry_close_duplicate(id, version, lead_id)`
     - `web_enquiry_delete(id, version)`: hard delete, only `new`/`claimed`, by the handler or an executive
     - `web_enquiry_convert(id, version, contact, owner, request_id)`:
       - row locked; caller must be the handler or an executive
       - a non-executive must be the owner, and the owner must be an active `sale`
       - inserts through the helper; the initial event copies version, hash and snapshot from the enquiry, with `notice_presented = true`, `followup_requested = true`, `survey_consent = false`, actor = caller
       - sets `lead_id`, `status = converted` and clears `ip_hash`
   - Checks in SQL (`begin … rollback`):
     - each rule above
     - `walkin_remove_lead` on a converted Lead removes its enquiry
     - existing walk-in check scripts still pass
     - anon HTTP: no gate → refused; gate → accepted
   - **As built (local only, not on prod):** `supabase/migrations/20261213100000_web_enquiries.sql`, checks `scripts/web-enquiries.check.sql`, `scripts/walkin-create-lead.check.sql`, `scripts/web-enquiries.check.mts`.
     - Shared insert helper is `private.walkin_insert_lead(actor, …)`; walk-in create keeps its signature and grants.
     - `web_enquiry_list(p_include_closed boolean default false)` returns `{new_count, items}` (max 200, newest first); each item has `duplicate: {lead_id, name, brand, owner_name}` or null.
     - Delete, close_duplicate and convert on a `new` enquiry need an executive; anyone else claims first. Reassign targets any active staff member or executive.
     - Errors for phase 2/3 messages: `access_denied` (42501, also a missing or wrong gate → HTTP 401), `web_enquiry_rate_limited` (PT429 → HTTP 429), `notice_version_not_accepted`, `invalid_contact`, `invalid_model`, `invalid_message`, `request_conflict` (22023 → 400), `already_claimed`, `enquiry_closed`, `stale_enquiry` (PT409).
2. **Site form**:
   - `/contact` page with an optional `?model=` (shown only if it is a published BKP model) and a thank-you state.
   - Server Action: honeypot, zod validation, salted IP hash, then the RPC call with the gate.
     - The IP comes from `x-real-ip`, else the first value of `x-forwarded-for`.
     - The request id is made with `crypto.randomUUID()` in the browser at submit time, never rendered into the page.
     - A refused submission keeps the typed values and shows phone and LINE.
   - One `*.check.mts` for the pure parts: honeypot, IP extraction, phone normalisation.
   - Public notice page on the site.
   - "ขอให้ติดต่อกลับ" links in the header, model page and mobile bar.
   - Env: `WEB_ENQUIRY_GATE`, `WEB_ENQUIRY_IP_SALT` (local `.env.local` values; prod is R0).
   - `DECISION PENDING` Vercel Preview: recommended **no gate on Preview**. The form then shows "ทดสอบส่งไม่ได้บน preview" with phone and LINE, so test submissions never reach the real inbox.
   - **As built (local only):** `/bkp/contact`, `/bkp/privacy` (both static, `cacheLife('hours')`), `src/lib/site/enquiry.ts` (+ `.check.mts`), `src/lib/site/web-notice.ts`, migration `20261213110000_web_privacy_notice_public.sql` (`public.web_privacy_notice_current(p_brand)` for anon; the current version is the constant in `private.web_privacy_notice_current_version()`).
     - The form sends the notice version it displayed (hidden field), so the stored evidence matches what the visitor read.
     - Missing `WEB_ENQUIRY_GATE` or `WEB_ENQUIRY_IP_SALT` → "ตอนนี้ส่งแบบฟอร์มไม่ได้" with phone and LINE.
     - Known gap: at 741–1100 px the header has no contact links at all (`.header-cta` hidden, mobile menu not shown yet); pre-existing layout.
3. **Back-office inbox**:
   - Page under walk-in with list, claim, reassign, duplicate close, delete with a confirm step, and convert (reusing the walk-in contact fields; owner picker for executives).
   - New-count badge in the nav.
   - The Lead page shows "มาจากเว็บไซต์" with the message and model through the link.
   - **As built (local only):** `/walkin/enquiries` (card list at all widths, "รวมที่ปิดแล้ว" via `?closed=1`), convert dialog reusing walk-in `ContactFields`, nav item "เรื่องจากเว็บไซต์" with a new-count badge, "มาจากเว็บไซต์" / "มีเรื่องซ้ำจากเว็บไซต์" block on the Lead page.
     - Migration `20261213120000_web_enquiry_inbox_reads.sql`: `web_enquiry_new_count()` and `web_enquiry_for_lead(uuid)`. Both must stay volatile: PostgREST runs stable functions read-only and `walkin_lock_actor` takes `FOR SHARE` locks (`scripts/web-enquiry-inbox-reads.check.sql` guards every `web_enquiry_*`).
     - Convert request id: one per row per server render.
     - Thai messages for the phase 1–2 codes (`invalid_model`, `invalid_message`, `notice_version_not_accepted`, `web_enquiry_rate_limited`) land in this phase; `src/lib/sales/error-map.check.mts` fails on #164/#165 alone.
4. **Go-live (R0, owner)**:
   - Notice text approved 2026-12-11: `20261214100000_web_privacy_notice_live.sql` makes `web-live-2026-12-11.1` current and stops accepting the placeholder.
   - Order matters. `next build` prerenders `/bkp/privacy` and `/bkp/contact` from `web_privacy_notice_current`, so any build fails (404) until the prod database has it; this is why Vercel is red on #165 and #166. But `20261212100000` (#132) drops the four-argument `sales_save_house_brief` that the live code still calls. So, in one low-traffic window:
     1. Merge all web PRs to `dev` in order (the `dev` preview stays red until step 3) and have the `dev` → `main` release PR ready.
     2. Set `WEB_ENQUIRY_GATE` and `WEB_ENQUIRY_IP_SALT` on Vercel Production only.
     3. `supabase db push`. From here saving a house brief fails on the live site.
     4. Merge the release PR at once; step 3's gap closes when the deploy finishes. Re-run the failed `dev` preview.
     5. Insert the gate hash row: the form accepts enquiries only from here. Do this when the BKP site itself goes live.
     6. Live submit test with a test phone, deleted afterwards.
   - Follows or joins the BKP site go-live (#129).

Later, separate issues: LINE Messaging API alert; Turnstile if spam appears; per-channel Lead report; Taraville site form (#130).

## Open
- `DECISION PENDING` rate-limit numbers (phase 1 defaults above) and Vercel Preview (phase 2 recommendation above).
