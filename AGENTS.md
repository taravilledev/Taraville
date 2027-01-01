<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Project working agreement

Before any edit read `docs/agent-guide.md` (the owner's standing rules), then `docs/delivery/work-tracker.md` (feature status) and `HANDOFF.md` if present. Talk to the owner in Thai; code, commits and docs in English.

- `docs/adr/`, `docs/delivery/` and `.docs/` are git-ignored, so a worktree does not have them: read and write them in the main checkout (first line of `git worktree list`).
- Start a branch from the remote, not from the local `dev`, which is usually behind: `git fetch origin`, then `git switch -c <name> origin/dev`.
- PRs go into `dev`; only a release or a hotfix goes into `main`. The app's Create PR button always names `main` as the base branch: pass `--base dev` anyway.
