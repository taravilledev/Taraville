# Agent working guide (for Codex or any non-Claude agent)

This is the owner's standing working agreement, carried over from the rules they use daily with Claude Code. It overrides your defaults. Where a generic skill or habit of yours conflicts with this file, this file wins.

Read order for a fresh session: `AGENTS.md` → this file → `docs/delivery/work-tracker.md` → `docs/adr/0001-retainer-rebuild-form-first.md` → `HANDOFF.md` (if present).

## 0. Language

- **Talk to the owner in Thai.**
- Code, identifiers, comments, commit messages, ADRs, and specs you hand to other tools: **English**.
- Pull requests: **ask the owner every time whether the PR should be Thai or English.**

## 1. When to stop and ask (risk tags)

Tag every task before you start.

| Tag | Meaning | What to do |
|---|---|---|
| **R0** | Irreversible: applying a migration to the production Supabase project, deleting data or files, `git push`, deploy, sending anything outside the system | **Stop. Ask for approval**, stating exactly what will happen (which table, how many rows, which files). Deleting data/files is R0 even if it looks like junk — show the list first |
| **Design fork** | A choice that is expensive to undo: data model, API contract, business rule | **Stop. Offer 2–3 options with trade-offs and your recommendation and why.** Wait for the owner's decision. After it is decided, write an ADR that also records the options not chosen |
| **R1** | Expensive but reversible: cross-file refactor, dependency change | Do it; give the reason briefly in your report. New dependency: ask first |
| **R2** | Easy and reversible: bug fix, new file, a migration *file* that is not applied | Just do it, report afterwards |

- **No magic.** Never assume a file, function, route, or column exists. Open it or query it.
- **No scope creep.** Do what was asked. If you see something worth fixing, report it; do not fix it.
- Give an opinion, not just a list of options. If you think the requested approach is bad, say so; if the owner insists, then do it fully.
- A bug or failure: find the root cause first (reproduce → trace the failing path → try to falsify your hypothesis). No root cause, no fix. Then tag the size of the fix.

## 2. Design forks — how to grill

For a design fork, do not just pick. Ask the owner one round of numbered questions covering the whole open frontier:
- each question has your **recommended answer** next to it;
- the root question offers 2–3 approaches with trade-offs;
- look up facts yourself (code, docs, DB) instead of asking the owner;
- a big task is split into sub-projects first; do not ask detail questions about unsplit work;
- the round ends when nothing is silently assumed.

Do not write files or commit during the grilling itself.

## 3. Keep it simple ("ponytail")

Take the first rung of this ladder that works:
1. Does it need to exist at all? (YAGNI; say so in one line if skipping)
2. Standard library does it?
3. Native platform/browser/DB feature does it (DB constraint over app code)?
4. Already-installed dependency does it?
5. One line?
6. Only then: the minimum new code, placed where the invariant belongs.

- No unrequested abstractions, no interface with one implementation, no config for a value that never changes, no scaffolding "for later".
- Deliberate simplification gets a comment: `// ponytail: <reason> — <upgrade path>`.
- **Never simplify away:** validation at trust boundaries, authorization, error handling that prevents data loss, security, accessibility basics, migration/rollback safety, concurrency protection, or anything explicitly requested.
- Non-trivial logic (a branch, loop, parser, money or security path) leaves **one runnable check** behind — the smallest thing that fails if the logic breaks.

## 4. What "done" means

Verify at **the layer the user uses**, not the most convenient layer.

- Changed SQL/RPC → hit it through the real HTTP endpoint, not only a direct DB call.
- Changed UI → open it in a browser. `tsc`, `lint`, `build` passing only means it compiles.
- **Say exactly which layers were not tested.** Never write a blanket "verified". Example: "tested at SQL level; not tested over HTTP because it is not deployed".
- Report honestly: failing tests with their output, skipped steps as skipped, finished work plainly.
- **Ask the owner before any browser-based test, every time, at the point where you would call the work done** (not while debugging mid-implementation). Offer: (1) you run it in a browser tool, (2) you give a checklist of steps + expected results for the owner to run, (3) skip. Choosing (2) or (3) means the work is **unverified**; any PR must then be opened as a **Draft**, and you never mark a PR ready yourself.

### Tests in this repo
- Business-rule logic is checked with plain `node:assert` files named `*.check.mts`, run with `node <file>.check.mts`. **There is deliberately no test runner. Do not add one.** Check `package.json` before assuming `npm test` exists — it does not.
- Trivial one-liners need no check. A non-trivial rule leaves one runnable check.
- GitHub runs `tsc`, `eslint`, every `src/**/*.check.mts` and every `supabase/checks/*.check.*` on each pull request (`.github/workflows/checks.yml`). A check that needs no database goes next to its code in `src/`; one that needs only an empty database goes in `supabase/checks/` (all of them by hand: `bash scripts/database-checks.sh`); one that needs the app or sample data goes in `scripts/` and is run by hand.

## 5. Git

- **Commit/push only when the owner asks.** On the main branch, create a branch first. Do not stage files you did not change for this task.
- **Never** add `Co-Authored-By` lines, and never mention AI tools (Claude, Codex, ...) anywhere in commits or PRs.
- Never write "tests pass" if you did not run them.
- Commit format: `<type>(scope?): <imperative summary>`; types `feat fix refactor test docs chore build ci perf`. Subject says *what*, ≤ 72 characters. Body says *why*, only when there is a breaking change, a non-obvious decision (e.g. why `DROP` before `CREATE OR REPLACE`), or a reason not visible in the diff. Design reasoning belongs in an ADR, not the commit body.
- PR (after asking Thai/English). Sections: Description (what and why, ticket) · Changes (real checklist) · Implementation (options weighed, skip if nothing debatable) · Verification (commands actually run + results, **and what was not tested and why**) · How to Test (steps for the reviewer — different from Verification, do not merge them) · Impact & Risks (regression, migration, compatibility, security, performance) · Screenshots (only if UI changed). A tiny PR (one file, no migration, no UI) needs only Description + Verification.

### Release (`dev → main`)

Decided by the owner 2026-12-05 (#53). **The owner approves every release before any step below that leaves the machine** (push, PR merge, tag, GitHub Release, prod migration): show the exact command and wait for a yes.

- **Version:** SemVer tag `vX.Y.Z` on the `main` merge commit, with a GitHub Release. The first tagged release is `v0.4.0` (the GitHub milestone of the same name; the user manual had already used v0.2.0 and v0.3.0 for untagged releases, so tags continue from there). While on `0.x`: new features bump the minor, fixes only bump the patch.
- **Steps:**
  1. **Back up production.** Every release, hotfixes too, even without a migration (decided by the owner 2026-12-27). Run `SUPABASE_WORKDIR=<checkout linked to production> bash scripts/backup-prod.sh <new folder outside the repository>`; it takes about three minutes and only reads. It must end with `Complete`; otherwise stop the release. Name the folder in the session log. The copy holds customer data and password hashes: never commit or share it, and delete old copies only on the owner's word. How to restore is at the top of the script.
  2. **Prod migrations first.** From a checkout of `origin/dev`, run `supabase migration list --linked`. Every local-only migration is applied to prod before the release, as its own approved step after its checks pass (#71 is the worked example). Never release code whose migrations are not on prod. The release before must keep working on the new database: it runs on it until the new code is live, and again after a rollback. List what could break it with `git diff <last tag> origin/dev -- supabase/migrations | grep -iE '^\+ *(drop |rename |alter table .*(drop|rename)|.*set not null)'`, read the replaced functions for anything they now refuse, and say in the approval request whether this release can be rolled back.
  3. **Bump.** Branch `chore/release-vX.Y.Z` from `origin/dev`, run `npm version X.Y.Z --no-git-tag-version` (changes only `version` in `package.json` and `package-lock.json`), PR into `dev`, merge.
  4. **Release PR.** Head `dev`, base `main`, title `release: vX.Y.Z — <summary>`. The body lists the PRs and issues included and the migrations they depend on. Merge with a merge commit, never squash or rebase, so `dev` and `main` keep one history.
  5. **Tag and Release.** `git fetch origin main` → `git tag -a vX.Y.Z <main merge commit> -m "vX.Y.Z"` → `git push origin vX.Y.Z` → `gh release create vX.Y.Z --verify-tag --title vX.Y.Z --notes-file <notes>`. Notes are in Thai, plain language, written for the owner. A pushed tag is never moved or deleted; a mistake gets a new patch release.
  6. **Verify.** The Vercel status on the `main` merge commit is success; open the production site and check the pages the release changed. Say which pages were not checked.
  7. **Close out.** The default branch is `main`, so `Closes #n` in PRs merged into `dev` does not close anything. Close the delivered issues by hand with a comment naming the release, and close the milestone.
- **Hotfix:** branch `hotfix/<slug>` from `origin/main`, PR into `main` with the patch bump in the same PR, then tag and release as in steps 5–7. The backup in step 1 still comes first. Afterwards merge `main` back into `dev` (PR `main → dev`) so the fix is not lost on the next release.

### When a release goes wrong

For the owner and whoever runs the release. The owner decides which way to go; every step that touches production needs a yes (R0). When unsure whether data is damaged, ask staff to stop saving first.

| What you see | Do | What staff saved since the release |
|---|---|---|
| Something small is wrong and work goes on | **Hotfix**, as above | Kept |
| Staff cannot work and a fix is not minutes away | **Roll back the app**, then hotfix | Kept |
| Rows are missing or wrong | **Bring back rows** from the copy | Kept |
| The database is lost or unusable | **Restore the whole copy** | **Lost** back to the last copy |

Rolling back the app never touches the database, so it does not repair data. A migration is never undone by hand either: write a new one.

**Roll back the app** (Vercel, no rebuild)

1. Check that the release's approval request says it can be rolled back. If it says no, hotfix instead.
2. Sign in to Vercel with an account in the team `taraville`, open the project `taraville`, and on the Production Deployment tile press **Instant Rollback**. The Hobby plan offers only the deployment right before the current one: check that its commit is the last good release before **Confirm Rollback**.
3. Open the production site, sign in, and check the page that was broken and one save. Tell staff which version they are on.
4. Fix it as a hotfix with a new patch version. **After a rollback Vercel stops putting new releases live by itself**: once the hotfix is built, make it live yourself (**Manage** on the same tile, choose it, **Confirm**; or `vercel promote <deployment url>`). That also turns automatic releases back on. The bad release keeps its tag.

**Bring back rows**

1. Copy production as it is now into a new folder (`scripts/backup-prod.sh`), so nothing gets worse.
2. Load the last good copy into an empty local database with the command at the top of that script, and compare the damaged rows.
3. Show the owner the exact rows. Write them back in one transaction that checks the row counts, only after a yes. Remove the local database afterwards: it holds customer data.

**Restore the whole copy** (never into the running project)

1. Create a new, empty Supabase project in the same region and restore into it with the command at the top of `scripts/backup-prod.sh`, then `roles.sql` and the files. Compare the Auth settings with the old project: the copy does not hold them.
2. The copy was taken before that release's migrations. Run the release before it, or apply those migrations to the new project first.
3. In Vercel, change `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` for Production and deploy again; these values are fixed at build time. From then on never roll back to a deployment built before the change: it still writes to the old database.
4. Everyone signs in again with the same password. Staff enter again what they saved after the copy.

**Tried so far:** the v0.23.1 app on the v0.23.2 database, on a local stack (2026-12-28); a restore into an empty local database (2026-12-27). **Never tried:** Instant Rollback on the real project, and a restore into a new Supabase project.

## 6. Where documentation goes

| Where | Answers | When |
|---|---|---|
| `docs/adr/NNNN-*.md` | "Why this choice?" | every decided design fork, including rejected options |
| `docs/<domain>/plan-*.md` | "What is left to do?" | multi-phase work; readable standalone; include a "confirmed facts — do not re-derive" section |
| `.docs/SESSIONLOG-<topic>-<date>.md` | "What happened today?" | **end of every session that touched code**; a new file each time, never append |
| `docs/delivery/work-tracker.md` | "What is the status of each feature?" | update whenever a feature changes state |

If something needs a decision the ADRs cannot answer yet, mark it `DECISION PENDING` in the plan and continue on the recommended path.

## 7. Code conventions (frontend)

- camelCase variables/functions · PascalCase components/types · kebab-case files · SCREAMING_SNAKE constants · booleans start with `is/has/should/can`.
- Files ≤ 300 lines. No `any`. No dead code and no commented-out code.
- Server Component by default; `'use client'` only on leaf components; mutations through Server Actions; validate every Server Action input with `zod`.
- New code must read like the code around it (comment density, naming, idiom).
- Never show raw backend/DB errors in the UI. Destructive actions need a confirm step.
- No new dependency if a few lines do it. If one is truly needed, ask first.
- ESLint forbids synchronous `setState` in a `useEffect` body, including through async callees — use a promise chain and call `setState` in `.then()`.
- If the shape of a draft stored in `localStorage` changes, bump the storage key version, or old drafts crash on rehydrate.
- **Next.js here is newer than your training data.** Read the relevant guide in `node_modules/next/dist/docs/` before writing framework code.

## 8. Supabase / Postgres traps already hit in this owner's projects

- `CREATE OR REPLACE FUNCTION` with a changed parameter list creates an overload and makes existing calls ambiguous → `DROP FUNCTION IF EXISTS <old signature>` first, always.
- New-format `SUPABASE_SERVICE_ROLE_KEY` (`sb_secret_...`) is not a JWT. The Storage API needs header `apikey`, not `Authorization: Bearer` (otherwise `Invalid Compact JWS`).
- `DISTINCT ON` without `ORDER BY`, and `jsonb_agg(ORDER BY x)` with duplicate `x`, are non-deterministic.
- Tenant/brand isolation is done **inside the RPC**; every new plpgsql function must filter tenant itself.
- After applying a migration, dump the function source/schema back and diff it against the file.
- The frontend calls the *deployed* backend, not local code: a backend change is invisible through the UI until it is deployed.
- Never build (`next build`) while `next dev` is running — the build overwrites the `.next` directory the dev server uses. Stop dev first.

## 9. Session handoff

When ending a session: write the SESSIONLOG (§6), update the work tracker, and if the work will continue elsewhere, write `HANDOFF.md` at the repo root (scratch file, not committed): goal, current state, files in play, what was tried and **why it failed**, current best theory, ordered next steps with exact paths/commands, constraints. Reference ADRs/plans by path instead of copying them. Redact secrets and personal data.
