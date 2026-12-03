# Tasks: Fallow 3.50 Upgrade
Spec: docs/specs/036-fallow-3-50-upgrade.md
Generated: 2026-12-03

All commands run via `devcontainer exec` (see CLAUDE.md). Order matters: bump fallow first
so `bun run fallow` reproduces the 6 failures, then fix them.

- [x] 1. Bump fallow — in `package.json` change `fallow` in `devDependencies` from `^3.46.0`
  to `^3.50.0`, then run `bun install` in the devcontainer to regenerate `bun.lock`. — done
  when: `bunx fallow --version` prints `3.50.0` (or higher within `^3.50.0`),
  `git diff --stat` shows only `package.json` and `bun.lock` changed, and `bun run fallow`
  fails with exactly the 6 unused-type-export findings listed in the spec.

- [x] 2. Un-export the 6 types — remove only the `export` keyword (keep the type and all its
  uses) from: `ResolveChannelInputResult` (`src/lib/channel-resolve.ts`), `ShutdownDeps`
  (`src/lib/shutdown.ts`), `UpsertSubscriptionResult` (`src/lib/subscribe.ts`),
  `FetchVideoDurationsResult` (`src/lib/youtube-api.ts`), `QueueRow`
  (`src/views/queue-list.tsx`), `WatchingPageProps` (`src/views/watching-page.tsx`). Do not
  add `fallow-ignore` comments or touch `.fallowrc.json`. — done when: `bun run fallow`
  exits 0 (the duplicate-code warnings may still print) and `bunx tsc --noEmit` is clean
  (no `TS4xxx` private-name errors; if any appear, stop and report rather than re-exporting).

- [ ] 3. [push] Final verification, flip spec to implemented, open the PR — run `bun test`,
  `bun run lint`, `bunx tsc --noEmit`, and `bun run fallow` clean across the repo; set
  `docs/specs/036-fallow-3-50-upgrade.md` frontmatter to `status: implemented`. Draft the PR
  (summary + test plan; note it supersedes Dependabot PR #66, which should auto-close after
  merge, else the user closes it manually; end with the Claude Code attribution line) per
  CLAUDE.md's git workflow: check this step's box *before* pushing, commit, then ask whether
  the user is pushing or Claude should; never merge. — done when: all four commands are
  green, spec is `implemented`, this file is fully checked, and the PR is open (or the user
  has been handed the push/PR command).
