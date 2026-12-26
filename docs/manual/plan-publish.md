# Publish the staff manual: plan

> **For the person or agent doing a phase:** one phase is one branch and one PR into `dev`. Do not commit, push, publish, edit the Google Docs or send a link without the owner's word.

**Goal:** staff open one link and read a manual that matches the screens they use, and each release updates it without anyone placing pictures.

**Decision:** ADR 0099. `docs/adr/` is git-ignored, so the rules that matter are repeated here: GitHub Pages, open to anyone with the link, `noindex`, made-up data only, one whole volume at a time.

**Status:** on the GitHub project board. This file keeps the details only.

## Confirmed facts, do not re-derive

- `manual/` is its own package. The app does not install it, and Vercel builds the app with the folder present.
- `.github/workflows/manual.yml` starts an empty database, serves the app, takes the pictures, checks them and builds the site in about 3 minutes. It runs on a pull request that touches the manual, on a push to `chore/release-v*`, and by hand. It publishes nothing.
- Pictures are not in git. CI keeps them for 3 days.
- The stock volume has 12 pages with the front page, and 50 pictures, on v0.22.2.
- The picture scripts run in the order of `manual.yml`: each one uses the sample bills, slips and sites of the ones before it. A new script goes into that list.
- The site is built for `/Taraville` on `taravilledev.github.io`; it was opened at that path locally and every picture loaded.
- Pages is off. Turning it on needs a repository admin.
- A `release` or manual run uses a workflow file that is already on `main`, so the manual must reach `main` first.
- `/stock` has no card page since v0.22.0 (ADR 0095). Do not copy steps from the Google Doc without checking the screen.

## Phases

| Phase | What | Done when |
|---|---|---|
| 1 | Bring `manual-trial` into `dev` | CI passes on the PR branch; the app's own checks and build are unchanged |
| 2 | Finish the stock volume, 30 pictures | every section below has a page; `check.mts` passes; the owner has read it |
| 3 | Publish | one real release puts the site up; a broken picture run leaves the old site in place |
| 4 | Send staff there | the app links to it; the old stock Doc says it is replaced and links to it |

### 1. Into `dev`

- PR from `manual-trial`. The branch fell 40 commits behind in two days, so do this before writing more pages.
- The workflow no longer runs on a push to `manual-trial`. It runs on a pull request that touches the manual, on a push to `chore/release-v*` as a rehearsal, and by hand once it is on `main`.
- The site uses the app's tab icon.

### 2. The rest of the stock volume

| Section in the Google Doc | Now on screen | Page in `manual/src/content/docs/stock/` |
|---|---|---|
| ภาพรวมระบบสต็อก | the menu group ก่อสร้าง | `index.md` |
| สิทธิ์งานสต็อก | ตั้งค่า, สิทธิ์พนักงาน | `access.md` |
| โครงการฝั่งสต็อก | ไซต์ก่อสร้าง | `sites.md` |
| บันทึกบิลซื้อ | บิลซื้อ | `bills.md` |
| ยอดคงเหลือและต้นทุนโครงการ | ของในคลัง, ไซต์ก่อสร้าง | `on-hand.md`, `sites.md` |
| แก้บิล ใบเบิก หรือยอดยกมาที่ยืนยันแล้ว | each paper's own page | `corrections.md`, `opening.md` |
| ค่าใช้จ่ายก่อสร้างทุกโครงการ | ค่าใช้จ่าย | `costs.md` |
| ของจากระบบเก่า | ปุ่มในหน้าสินค้าและผู้ขาย | `legacy.md` |

Each page lists `src/lib/nav.ts` in `covers`, so a renamed menu fails the check.

### 3. Publish

- Second job in `manual.yml`, after the build: upload the site and deploy it. Only this job gets `pages: write` and `id-token: write`. Pin the actions by commit.
- Runs when a GitHub Release is published, and by hand from `main` for a corrected word.
- Admin, once: Settings, Pages, source "GitHub Actions"; environment `github-pages` allows `main` and tags `v*`. By default only the default branch may deploy, and a release runs on a tag.
- If pictures or checks fail, nothing is deployed: the site stays on the last good version and the app's release is not held back.
- Way back: run the workflow again on the last good tag.

### 4. Send staff there

- Link in the app's menu. `DECISION PENDING`: at the bottom beside ตั้งค่า (recommended), or in the account menu.
- Top of the old stock Doc: replaced, with the link. The Doc is kept.
- The other three volumes stay in Google Docs until each is whole on the website.

## Not tested yet

- Publishing to Pages, and publishing from a tag.
- Whether the `github.io` address forwards after a company domain is added. The link in the app keeps that change in one place.
