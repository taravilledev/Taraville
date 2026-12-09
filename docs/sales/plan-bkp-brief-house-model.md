# Plan — link the BKP house brief to House Models (#132)

Decision: ADR 0082 (`docs/adr/0082-bkp-house-brief-links-house-model.md`). Status lives on the project board, not here.

## Confirmed facts — do not re-derive
- Brief storage: `private.sales_cases.house_brief` jsonb, BKP only (check constraint), added in `20261106070944_bkp_house_brief.sql`.
- Save RPC: `private/public.sales_save_house_brief(p_case_id uuid, p_version bigint, p_brief jsonb, p_request_id uuid)`, latest body in `20261106070944_bkp_house_brief.sql`. Requires `financial.prepare`, BKP, not cancelled; version check `stale_case`; replay key `house_brief.save`.
- Case read: `private.sales_case_detail`, latest body in `20261207110000_sales_handover_close.sql`. Returns `house_brief` only when `financial.view`.
- House Models: `private.sales_house_models(brand, code, name, storeys, bedrooms, bathrooms, usable_area_m2, is_active, ...)` from `20261209100000_house_models.sql`.
- `sales_bootstrap` returns `house_models` only to users who can create cases or hold `catalog.manage`/`website.manage`. That set does not cover everyone with `financial.prepare`, so the case page must get its options from `sales_case_detail`.
- Pattern to copy: Plot link `20261210110000_plot_house_model_link.sql` (FK column, partial index, active-or-already-linked check, drop old signature first) and the picker in `src/app/(backoffice)/sales/settings/catalog/unit-form.tsx`.
- UI: `src/app/(backoffice)/sales/[id]/house-brief-panel.tsx` (server, uncontrolled inputs with `defaultValue`), `house-brief-editor.tsx` (client toggle), action `src/app/(backoffice)/sales/house-brief-actions.ts`, schema `src/lib/sales/house-brief.ts`, case type `src/lib/sales/models.ts`.
- Prod data was not inspected (MCP has no prod read access). No backfill, so none is needed.

## Steps
1. **Migration** `supabase/migrations/20261212100000_bkp_brief_house_model.sql`:
   - `alter table private.sales_cases add column house_model_id uuid references private.sales_house_models(id)`, check `house_model_id is null or brand = 'BAAN_KUNAPAP'`, partial index.
   - Drop both `sales_save_house_brief(uuid,bigint,jsonb,uuid)`; recreate with `p_house_model_id uuid` (no default) before `p_request_id`, include it in the replay payload, accept only a `BAAN_KUNAPAP` model that is active or equals the current link; error `house_brief_model_invalid`. Same grants.
   - Replace `sales_case_detail`: add `house_model_id`, plus `house_model_options` (BKP models that are active or currently linked: id, code, name, storeys, bedrooms, bathrooms, usable_area_m2, is_active) inside the `v_finance` branch for BKP cases.
   - Header comment: latest bodies replaced, rollback steps, "not applied to any remote project".
2. **Types/action**: `models.ts` adds `house_model_id` and `house_model_options`; the action reads `house_model` from the form (uuid or empty) and passes it; `error-map.ts` maps `house_brief_model_invalid` to Thai text.
3. **UI**: a small client leaf for the select that fills empty inputs on change (by `name` in the same form); panel adds the select above "แบบบ้าน" and the summary line. Copy from the UX review below.
4. **Check**: one `*.check.mts` for the fill-only-empty rule if it ends up as a pure function.
5. **Verify**: `supabase db reset` locally, SQL checks inside `begin … rollback` (wrong brand, inactive new link, keep inactive existing link, non-BKP case), HTTP via the app, browser walk by a subagent (owner to approve per agent-guide §4), `tsc`, `lint`.

## UX review (2026-12-09, code-only, no browser) — adopted
Verdict: build with changes. Adopted into step 3:
1. **Switching models**: track which inputs the form filled in this edit; an untouched filled input counts as empty on the next pick. Clearing the select keeps values. (Pure function → the `*.check.mts` in step 4.)
2. **Say what was filled**: `role="status"` line under the select, e.g. "เติมให้แล้ว: แบบบ้าน, จำนวนชั้น, ห้องนอน · ไม่แทนช่องที่กรอกไว้: ห้องน้ำ". Bedrooms/bathrooms sit in another fieldset and fall off-screen on mobile.
3. **Copy**:
   - select label "อิงแบบบ้าน"; first option "ยังไม่ระบุ / ไม่อิงแบบ" (old cases are not "new designs", only unpicked)
   - help with models: "เลือกแบบที่ใช้เป็นต้นแบบ ปรับแก้ได้ก็เลือกได้ · ระบบจะเติมเฉพาะช่องที่ยังว่าง"
   - help with no active BKP model: "ยังไม่มีแบบบ้านของบ้านคุณภาพที่เปิดใช้งาน · ให้ผู้ดูแลแค็ตตาล็อกเพิ่มที่ ตั้งค่า → แค็ตตาล็อก → แท็บ “แบบบ้าน”" (count active only; sales may lack `catalog.manage`; do not copy `unit-form.tsx:30`, which counts inactive too)
   - text field label "แบบบ้าน (ที่พิมพ์ในใบเสนอราคา)", help "เช่น C101 ปรับห้องครัว"
   - summary first line: dt "อิงแบบ", dd "C101 · <name>", suffix "(ปิดใช้งาน)" when inactive; hidden when unlinked
4. Select first in "ตัวบ้าน", text field right after it.
5. `house-brief-editor.tsx` focuses `querySelector("input")`, so it skips the select: use `"input, select, textarea"`.
6. `filledFields` in `house-brief-panel.tsx` must count the link, or a link-only brief shows "ยังไม่ได้ระบุ" and the button says "เพิ่มความต้องการ".

Implementation notes: the panel is a server component (`node:crypto`), so the form body that fills values becomes a client leaf; model field is `storeys`, brief field is `stories`.

Not adopted: "text matches a code, link it?" hint (nice-to-have). Known, not changed: the quotation editor prefers the previous revision's values and the design-plan area over the brief (`quotation-editor.tsx` `initialHouse`), so linking after a quotation exists does not change the next revision.
