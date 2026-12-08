# Website content: House Models and Development pages for both brands

Owner-approved 2026-12-07. The decisions are recorded in ADR 0078 (web content separate from the sales catalog, Publication Status, public RPCs) and ADR 0079 (House Model record, Plot link, permission split). Terms are in `CONTEXT.md`: House Model, Publication Status, Public Plot Status. Status is tracked on the project board, one issue per phase below; this file holds the details only.

## Scope
- **In:** data model, back office in `/sales/settings/catalog`, `website-media` bucket, public read RPCs.
- **Out (later issues):** BKP site from the landing prototype, Taraville site, website lead capture (public write path, PDPA/consent/spam), clickable site plan, BKP portfolio of finished homes, and linking `house_brief.model` to House Models.

## Facts this plan relies on
- `/sales/settings/catalog` already manages Developments (name, address, is_active) and Plots (code, `details.model` free text, areas, layout, build status, list price, is_active). Writes go through `public.sales_save_development` / `sales_save_unit` and require `catalog.manage`, which is Executive-only by default.
- Developments and Plots are Taraville-only: there is no brand column, and `sales_cases` allows `unit_id` only for `TARAVILLE`.
- `details.model` is copied into the case `details` snapshot (`sales_create_case`, `sales_change_reserved_unit`) and read by the Sales Summary (`src/app/sales/documents/[id]/page.tsx`) and the plot picker (`src/app/sales/new/plot-table.tsx`).
- Property Sale status is `draft | reserved | contracted | completed | cancelled`. A Reservation is active while `released_at is null`. Closeout cancels a case without releasing its Reservation, and release requires the case to be cancelled first (`cancel_before_release`).
- `sales_set_capability` refuses non-`stock.*` actions for Staff-role users (`stock_only_role`). `sales_bootstrap` loads the catalog only for `case.create` / `catalog.manage` holders, and the settings shell shows the catalog tab only when `can_catalog` is true or Developments exist.
- `anon` has no read path, and both existing buckets (`sales-evidence`, `stock-evidence`) are private.

## Rules (kept here in full so the plan reads on its own)
- **Visible** = content is `published` **and** the catalog record is active. A Plot is shown only while its Development is visible.
- **Public Plot Status:**
  - `sold` = a case on the Plot is `contracted` or `completed`;
  - `reserved` = otherwise, an unreleased Reservation exists (any case status);
  - `available` = everything else.
- **Development starting price** = min list price of its available, active Plots; null when there are none. With one available Plot this equals its price (accepted).
- **Inactive vs hidden:** inactive ("ปิดใช้งาน", `catalog.manage`) removes a model from the Plot picker and the site, but existing links stay. Hidden is a Publication Status (`website.manage`) and removes the item from the site only.

## Phases
Each phase = one issue = one PR. Everything below is local work (R1/R2). Any prod migration is R0 and needs owner approval.

### 1. House Model record + catalog tab
- **Migration:** private House Model table with brand, code (unique per brand, `^[A-Za-z0-9-]+$`), name, series, storeys, bedrooms, bathrooms, parking, usable_area_m2, min_land_wah2, frontage_m, depth_m, is_active, version and audit columns.
- **RPC:** `sales_save_house_model` under `catalog.manage`, following the `sales_save_unit` pattern (version → PT409, `request_id`, event in `sales_events`).
- **UI:** "แบบบ้าน" tab in `/sales/settings/catalog` with a brand filter, list and form. Series is a text input that suggests values already used. Active/inactive uses the same switch wording as Developments and Plots.
- **Code lock:** once the model's content has ever been published (phase 4 sets the marker), the RPC refuses a code change. Until then the code is editable.
- **Checks:** RPC regression for a stale version, a replay and a refused non-holder; browser run as Executive to create, edit and set inactive.

### 2. Plot → House Model link
- **Migration:** optional House Model reference on `sales_units`. The save RPC accepts only an active `TARAVILLE` model and also writes the model code into `details.model`.
- **Backfill:** trimmed, case-insensitive match of `details.model` to a Taraville model code. Unmatched values are reported and left untouched. Read the real `details.model` values first.
- **UI:** the Plot form's model field becomes an optional picker (empty = land only). The old text still shows on Plots that are not linked.
- **Checks:**
  - backfill dry-run counts;
  - a BKP model is refused;
  - a case opened from a linked Plot still shows the model on its Sales Summary;
  - browser run of the Plot form.
- **As built (#124, migration `20261210110000_plot_house_model_link.sql`, check `scripts/plot-house-model.check.mts`):**
  - **No backfill.** Prod had 0 Developments and 0 Plots on 2026-12-08 (select-only count, owner-approved), so there was nothing to match. A Plot left unlinked keeps its typed text, and the form offers it as "ข้อความเดิม: …" until someone picks a model.
  - `sales_save_unit` takes a new required `p_house_model_id`, with no default, so leaving it out can never unlink a Plot. The old 8-argument function was dropped.
  - Only a new link must be an active TARAVILLE model. A Plot keeps its link if the model is later set inactive.
  - `sales_bootstrap` now also returns `units[].house_model_id`.

### 3. `website.manage` permission + `website-media` bucket
- Add the `website.manage` action with `scope='all'` only, Executive by default and grantable to Sale and Staff:
  - exempt it from `stock_only_role` in `sales_set_capability`;
  - make `sales_bootstrap` load the catalog for its holders;
  - show the catalog tab in the settings shell when `can_website` is true. A holder without `catalog.manage` sees the existing read-only note on core fields.
- Checks: grant to a Staff user succeeds; that user opens the catalog page, cannot save a Development, Plot or House Model, and sees no Lead data.
- Public bucket `website-media` (jpeg/png/webp, 5 MB). Only `website.manage` holders may write; `anon` may read objects.
- **Checks:** a non-holder's upload is refused; an anon GET of an object works; anon list and write are refused.

### 4. Web content for House Models and Developments
- **Migration:** private content rows, each with its own `version`.
  - Common fields: Publication Status `draft|published|hidden`, tagline, description, highlights[], images[] as `{path, caption, alt, kind: hero|gallery|plan, floor?}`.
  - House Model rows also carry starting_price; the slug is the model code, lowercased.
  - Development rows also carry slug (unique), map_url, facilities[] and site_plan.
- **RPC:** `sales_save_web_content` under `website.manage`, with the same version, idempotency and event pattern.
- **UI:** "หน้าเว็บ" section on the Development and House Model forms, shown only to `website.manage` holders. It has image upload (pattern from `src/app/sales/evidence-upload.tsx`, public bucket), status buttons, a warning when editing a published slug, and default alt text "<name> <caption>".
- **First publication** of a House Model marks it as published-once, which locks its code (phase 1).
- **Checks:** a `catalog.manage`-only user cannot save content; a `website.manage`-only user cannot edit core fields; after publishing, editing the model code is refused; browser run of upload, publish and hide.
- **As built (#126, migration `20261209110000_web_content.sql`):**
  - Tables `private.sales_web_house_models` and `private.sales_web_developments`, one row per item, keyed by the item id. Starting price is stored in cents.
  - The site plan is an image with kind `site_plan` (Developments only) instead of its own column, so one image list handles every picture. Plans (`kind = plan`) are House Models only.
  - The RPC checks each image path is `house-models|developments/<item id>/<uuid>.(jpg|png|webp)` and exists in `website-media`. It fills a blank alt with "<name> <caption>" at save time.
  - Drafts are read through `sales_web_contents()` (website.manage only), not `sales_bootstrap`, so sales pages do not carry them.
  - "หน้าเว็บ" is its own drawer next to "แก้ไข", not a section inside the catalog form, because the two saves have different permissions and versions. A website-only holder sees only this button.
  - Not built: no image reorder beyond "move up", and no delete from the bucket (ADR 0078 §7).

### 5a. Public RPCs: House Models (unblocks the BKP site)
- `public.web_house_models(brand)` and `public.web_house_model(brand, slug)`: SECURITY DEFINER, `grant execute to anon`, whitelisted JSON only.
- Depends on phases 1, 3 and 4. Phase 2 is not needed.
- **Check (HTTP, anon key only):** no internal id appears, and no draft, hidden or inactive model appears.
- **As built (#127, migration `20261210100000_web_house_model_rpcs.sql`, check `scripts/web-house-models.check.mts`):**
  - `web_house_models(p_brand)` → array ordered by series, code. Each card has `slug, code, brand, name, series, storeys, bedrooms, bathrooms, parking, usable_area_m2, min_land_wah2, tagline, starting_price, hero {path, alt, caption}`.
  - `web_house_model(p_brand, p_slug)` → the card plus `frontage_m, depth_m, description, highlights[], images[] {path, kind, alt, caption, floor}`. It returns `null` when the model is missing or not visible. The slug match ignores case and outer spaces.
  - Null fields are left out. `starting_price` is in baht with 2 decimals.
  - An image `path` is a `website-media` object name. The site builds `<supabase url>/storage/v1/object/public/website-media/<path>`. Paths contain the House Model uuid folder from phase 4, so no id *field* is returned, but the uuid shows in image URLs.

### 5b. Public RPCs: Developments and Plots (Taraville)
- `public.web_developments()` and `public.web_development(slug)`. Plot rows are `{code, house_model_slug | null, status}`, plus the starting price.
- Depends on phase 2 and 5a.
- **Checks (HTTP, anon key only):**
  - no list price per Plot, customer field or internal id appears;
  - the status mapping is correct for each case state, including cancelled-but-unreleased (`reserved`) and draft without a Reservation (`available`);
  - an inactive Plot or Development is excluded.
- **As built (#128, migration `20261210120000_web_development_rpcs.sql`, check `scripts/web-developments.check.mts`):**
  - `web_developments()` → array ordered by name. Each card has `slug, name, address, tagline, starting_price, hero {path, alt, caption}`.
  - `web_development(p_slug)` → the card plus `description, highlights[], facilities[], map_url, images[] {path, kind, alt, caption}, plots[]`. It returns `null` when the Development is missing or not visible. The slug match ignores case and outer spaces.
  - `plots[]` = active Plots ordered by code, each `{code, status, house_model_slug}`. `house_model_slug` is present only while that House Model is itself visible, so the site never links to a 404.
  - `starting_price` = min list price of active `available` Plots, in baht with 2 decimals, and left out when there is none. Null fields are left out.
  - `address` is the Development's address from the catalog. It is shown because a project location is public anyway (there is also `map_url`).
  - The check opens real cases through `sales_create_case`, then sets case status and Reservations in SQL, because walking the contract flow is not what it tests.

## Open
- (Closed 2026-12-08) The phase 2 backfill was dropped: prod had no Plots.
