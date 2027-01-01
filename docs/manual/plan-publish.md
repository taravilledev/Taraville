# Publish the staff manual: plan

> **For the person or agent doing a phase:** one phase is one branch and one PR into `dev`. Do not commit, push, publish, edit the Google Docs or send a link without the owner's word.

**Goal:** staff open one link and read a manual that matches the screens they use, and each release updates it without anyone placing pictures.

**Decision:** ADR 0099. `docs/adr/` is git-ignored, so the rules that matter are repeated here: GitHub Pages, open to anyone with the link, `noindex`, made-up data only, one whole volume at a time.

**Status:** on the GitHub project board. This file keeps the details only.

## Confirmed facts, do not re-derive

- `manual/` is its own package. The app does not install it, and Vercel builds the app with the folder present.
- `.github/workflows/manual.yml` starts an empty database, serves the app, takes the pictures, checks them and builds the site in about 4 minutes. It runs on a pull request that touches the manual, on a push to `chore/release-v*`, when a GitHub Release is published, and by hand. Only a run on `main` or a `v*` tag publishes.
- Pictures are not in git. CI keeps them for 3 days.
- The stock volume has 12 pages with the front page, and 50 pictures.
- The picture scripts run in the lines of `manual.yml`, some of them at the same time. Each script uses the sample bills, slips and sites of the ones before it, and lines that run at the same time show nothing of each other. A new script goes after the pages whose data it uses, in a line that nothing running beside it touches.
- The site is built for `/Taraville` on `taravilledev.github.io`; it was opened at that path locally and every picture loaded.
- Pages is on since 2026-12-27, and the site is live at https://taravilledev.github.io/Taraville/ since v0.22.3. Changing its settings needs a repository admin.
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

- The job `publish` in `manual.yml` deploys what `build` packed. Only this job gets `pages: write` and `id-token: write`. Every run packs the site, so a pull request tests that step too.
- Runs when a GitHub Release is published, and by hand from `main` for a corrected word.
- Admin, once (done 2026-12-27):
  1. Settings, Pages, Build and deployment, Source: "GitHub Actions".
  2. Settings, Environments, `github-pages`, Deployment branches and tags: "Selected branches and tags" with the branch `main` and the tag `v*`. A release runs on a tag, and without the tag rule GitHub may refuse it.
- If pictures or checks fail, nothing is deployed: the site stays on the last good version and the app's release is not held back.
- Way back: `gh workflow run manual.yml --ref <last good tag>`. The first tag that can do this is v0.22.3.
- Try again after a failure: start a new run the same way. "Re-run all jobs" fails, because the run then holds two packed sites and the deploy action refuses to choose. "Re-run failed jobs" works within a day when only `publish` failed.
- After the first deploy, open the site by its link and check: pictures load, links between pages work, search finds a Thai word, and the page source says `noindex`.

### 4. Send staff there

- Link in the app's menu: at the bottom, on the same row as ตั้งค่า, in a new tab. A row of its own pushed ตั้งค่า under the account button on a 640px high screen. The address is `MANUAL_URL` in `src/lib/nav.ts`.
- Top of the old stock Doc: replaced, with the link. The Doc is kept. The owner reads the wording first, and it goes in after the release that carries the link, because it names the menu item.
- The other three volumes stay in Google Docs until each is whole on the website.

## Not tested yet

- Going back with an older tag, and a failed run leaving the old site up.
- Whether the `github.io` address forwards after a company domain is added. The link in the app keeps that change in one place.
