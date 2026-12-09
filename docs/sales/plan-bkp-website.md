# Baan Kunapap public website (#129)

Decisions: ADR 0081 (hosting, domains, caching, images, URLs, SEO, port, contact). It builds on ADR 0078 (web content, public RPCs) and ADR 0079 (House Model). Status lives on the GitHub board (project 1), not here. Each phase is one issue and one PR into `dev`.

## Scope
- **In:** BKP site with landing (`/`), catalog (`/models`), and detail pages (`/models/<slug>`), all read from `web_house_models` / `web_house_model`. Also invalidation on publish, SEO basics, and go-live on a custom domain.
- **Out:** website lead capture (#131), the Taraville site (#130, which reuses phase 1), a portfolio of finished homes, the frontage filter, and `Product/Offer` JSON-LD.

## Confirmed facts (do not re-derive)
- Next.js 16.4.6, React 19.3.0. `next.config.ts` has `cacheComponents: true`, `partialPrefetching: true`, no `images` config. `vercel.json` = `{"regions":["hnd1"]}`. Read `node_modules/next/dist/docs/01-app/` before framework code (AGENTS.md).
- Under `cacheComponents`:
  - Segment `revalidate` and `dynamicParams` are build errors.
  - Use `'use cache'`, `cacheLife` and `cacheTag`.
  - `revalidateTag(tag, 'max')` needs its second argument. `updateTag(tag)` works in Server Actions only.
  - `generateStaticParams` must return at least one param (docs: `03-api-reference/04-functions/generate-static-params.md`, `02-guides/migrating-to-cache-components.md`).
- Multiple root layouts: remove the top-level `layout.tsx` and put one in each route group (`01-getting-started/02-project-structure.md` § Creating multiple root layouts). Host rewrites: `05-config/01-next-config-js/rewrites.md` (`has: [{ type: 'host' }]`).
- Current `src/app`:
  - No route groups. Top-level routes: account, dashboard, leads, login, privacy, sales, stock, summary, walkin.
  - Also at top level: `page.tsx` (redirects to `/dashboard`), `not-found`, `error`, `global-error`, `icon.png`, `favicon.ico`.
  - Root layout: `lang="th"`, robots noindex, Tailwind v4 `globals.css`, fonts from `src/app/walkin/app-fonts.ts`, sonner Toaster.
- `src/proxy.ts` matcher covers back-office paths only. Auth is enforced in `requireStaff` (`src/lib/supabase/staff.ts`).
- `serverClient` (`src/lib/supabase/server.ts`) is cookie-based and awaits `connection()`, so it is unusable for cached pages. `scripts/web-house-models.check.mts` shows the anon `fetch` pattern to `/rest/v1/rpc/<name>`.
- Back-office save actions that change what the site shows: `saveWebContent` (`src/app/sales/settings/catalog/web-content-actions.ts`) and `saveHouseModel` (`src/app/sales/settings/catalog/house-model-actions.ts`).
- RPC contract: see `docs/sales/plan-website-content.md` §5a "As built".
  - The list card has no `frontage_m`.
  - Null fields are omitted.
  - `starting_price` is baht with 2 decimals.
  - Brand value is `BAAN_KUNAPAP`.
- Brand constants: `src/lib/walkin/companies.ts` (`COMPANIES.BAAN_KUNAPAP`: brand name, company name, logo `/brand/baan-kunapap-logo.jpg`).
- Prototype: `/Users/arty/Desktop/Projects/Taraville_pj/outputs/baan-kunapap-landing/` (gitignored).
  - Files: `index.html`, `housetype.html`, `c101–c104.html`, `m201/m202.html`, `styles.css` (276 lines, 11 `:root` vars, local Sarabun woff2 in `assets/`), `catalog-filters.js` + `.check.mjs`.
  - Detail pages share one layout. The m-series adds a second floor plan.
- Prod has no published House Model yet.
- Vercel (dashboard, read 2026-12-09):
  - team `taraville`, plan **Hobby**;
  - project `taraville`, repo `taravilledev/Taraville`, production branch `main`, Node 24.x;
  - only domain `taraville.vercel.app`, and the team owns no domains;
  - Vercel Authentication on, Standard mode;
  - env `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` on Production and Preview.
  - The Vercel MCP connector is a different account and gets 403 on team `taraville`, so read Vercel through the browser.
- No brand domain resolves today.

## Phases

### 1. Site shell: root layouts, host routing, anon data client
- Move every existing top-level route and the special files into `src/app/(backoffice)/` together with the current `layout.tsx`. URLs stay unchanged. Handle top-level not-found under multiple root layouts per the docs.
- Add `src/app/(site)/bkp/layout.tsx`, the site root layout:
  - `lang="th"`, `robots: noindex` until phase 5;
  - its own CSS: tokens file plus ported prototype CSS;
  - local Sarabun;
  - no Tailwind, no Toaster.
- Tokens: promote the prototype's `:root` vars to `src/app/(site)/bkp/tokens.css`.
  - Use semantic names with no brand in them, e.g. `--color-primary`, not `--color-bkp-primary`. Cover colour, type, space, radius and shadow.
  - These are the BKP values. #130 supplies its own values for the same names.
- `next.config.ts`: host rewrite from the BKP domain `/:path*` to `/bkp/:path*`. The domain comes from an env var, so preview works with none set.
- Anon read helper:
  - plain `fetch`, `'use cache'`, `cacheTag('web-house-models:BAAN_KUNAPAP')`, `cacheLife` of about 1 hour;
  - validate the RPC response shape at the boundary with zod.
- Brand contact placeholders next to `src/lib/walkin/companies.ts`: phone, LINE, address. Mark them clearly as placeholders.
- **Checks:**
  - every back-office route still loads, and the login redirect still works;
  - `/bkp` renders with no Tailwind classes or theme leaking in;
  - on a site host, `/login` returns 404 (simulate with a Host header locally);
  - `next build` passes.

### 2. Landing + catalog
- Port `index.html` to `/` and `housetype.html` to `/models` as Server Components, using one shared card component.
- Remove the consultation form. Add phone and LINE calls to action in four places: header, landing CTA section, footer, and a mobile sticky bar.
- Remove the unverified claims ("10+ years", "warranty").
- Client filter as a leaf client component over the RPC list: budget band, series, min land. No frontage filter. Port the logic of `catalog-filters.js` and keep its check as a `*.check.mts`.
- Empty state: "กำลังอัปเดตแบบบ้าน" plus contact calls to action.
- **Checks:**
  - the filter `*.check.mts`;
  - browser at 390 and 1440 px with locally published models;
  - browser with no published models (empty state).

### 3. Detail page + images
- `/models/[slug]`:
  - `generateStaticParams` from the list, with a placeholder param when the list is empty;
  - `notFound()` when `web_house_model` returns null;
  - sections per `c101.html`: breadcrumb, hero, specs, highlights, floor plans with the enlarge popover, consult calls to action;
  - omit spec rows whose field is absent.
- `next/image` for all `website-media` images:
  - `remotePatterns` limited to `/storage/v1/object/public/website-media/**` on the Supabase host;
  - `minimumCacheTTL` 31 days;
  - alt text from the RPC.
- **Checks:**
  - unknown slug, and a hidden or draft model, show the site's not-found page with noindex.
  - Under Cache Components that response is a soft 404 (HTTP 200), because the shell is sent before `notFound()` runs (Next docs `03-file-conventions/loading.md` § Status codes). Accepted: noindex keeps it out of search. A real 404 would need a slug check in Proxy.
  - URLs that match no route still return a real 404 through `global-not-found`;
  - browser check of the C and M layouts;
  - image requests go through `/_next/image`.

### 4. Freshness + SEO
- After a successful save, `saveWebContent` and `saveHouseModel` call `updateTag('web-house-models:<brand>')`.
- Per-page `generateMetadata`: title, description, canonical, OpenGraph from the hero.
- `sitemap.ts` and `robots.ts` for the site. JSON-LD `Organization` only once real contact details exist (DECISION PENDING: real details).
- **Checks:**
  - publish, hide and edit in the back office each show up on the site on the next load (browser, local);
  - deactivating a model in the catalog removes it from the site;
  - the sitemap lists the published slugs only.

### 5. Go-live (R0 — each step needs owner approval)
- Gate:
  - the Vercel team `taraville` is upgraded to Pro (Hobby terms forbid commercial use);
  - at least one model is published on prod;
  - real phone, LINE and address are in place;
  - real photos replace the AI images.
- Add the domain to the Vercel project, set DNS, and set apex canonical with `www` redirecting to apex.
- Set the domain env var and remove `noindex`.
- `src/app/global-not-found.tsx` (real 404 for unmatched URLs such as `/xyz/abc`) gets "ไม่พบหน้านี้" and one link to `/`. On its own domain `/` is the site home, and on the back-office domain it is the back office, so one link fits both (owner, 2026-12-09). It stays as it is until then.
- **Checks:** prod pages load on the domain, the back-office domain is unaffected, and `/login` on the site domain returns 404.

## DECISION PENDING
- **Domain name** for BKP, and who manages DNS. Code proceeds with an env var. Needed in phase 5.
- **Real contact details** (phone, LINE ID or link, office address) and real photos. Phases 2–4 use placeholders; phase 5 is blocked without them.
- **Vercel Pro upgrade** for team `taraville`: decided by owner 2026-12-09 (upgrade before go-live). The owner does it; it must happen before phase 5.

## Risks
- Phase 1 moves many files. Keep that PR a pure move plus the new site layout, and verify every back-office route in the browser.
- One deploy for back office and sites: a broken back-office build blocks site fixes.
- A `use cache` runtime entry lives in memory per instance. The tag invalidation plus the 1-hour `cacheLife` bounds staleness. Verify on a Vercel preview in phase 4, not only locally.
