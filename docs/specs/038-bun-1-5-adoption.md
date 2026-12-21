---
status: implemented
created: 2026-12-21
---

# Bun 1.5 Adoption

## Context

Bun 1.5.0 shipped 2026-12-18 ([release notes](https://bun.com/blog/release-notes/bun-v1.5.0)).
Tubeshelf never pins Bun (`oven/bun:1` in the Dockerfile and devcontainer, `bun-version: "1"`
in every CI job), so dev, CI and the next production image build are already on 1.5. This
spec confirms none of 1.5's breaking changes bite, and adopts the built-ins that are a real
fit. Scoping history: `docs/features/015-bun-1-5-adoption.md`.

Already verified on Bun 1.5.0 in a recreated devcontainer: `bun test` 369 pass / 0 fail,
`bun run lint` clean, `bunx tsc --noEmit` clean, `bun check` clean (74 files, ~0.4s), all with the old `bun-types@1.4.5` still installed; re-verify after the bump.

Same shape of work as `docs/specs/035-biome-2-6-upgrade.md`, `036-fallow-3-50-upgrade.md`
and `037-hono-5-biome-2-6-11.md`. No runtime dependency changes (only the `bun-types` devDependency), but a Dockerfile
change alters the production image build; whether to cut a release is the user's call after
merge and out of scope here.

## Scope

In:
- Breaking-change audit (findings in Design) plus fixes for anything that turns up.
- Bump `bun-types` `^1.4.5` → `^1.5.0` (via `bun update bun-types`, committing `bun.lock`
  so `--frozen-lockfile` in CI/Docker passes); keep `tsconfig.json`'s `types: ["bun-types"]` working.
- Replace `bunx tsc --noEmit` with `bun check` in: the `pr.yml` `typecheck` job,
  `CONTRIBUTING.md`, `.github/pull_request_template.md` (checkbox reworded to "`bun check` passes"), and `CLAUDE.md`'s "Final
  verification" section. Keep the `typescript` devDependency. Historical docs (older specs, `docs/specs/tasks/*`)
  keep their `bunx tsc --noEmit` mentions; don't grep-and-replace them.
- Dockerfile: `bun pm fetch` + `bun install --offline --frozen-lockfile` layer-caching
  pattern in both stages; confirm the `oven/bun:1-alpine` base still provides `shadow` and
  `su-exec` and `docker-build-check` passes.
- Evaluate `bun test --parallel` and `bun test --check`; adopt only if clearly worth it.
- Look for new 1.5 APIs that are a real fit (e.g. `bun:sqlite` `db.function`/hooks); adopt
  only with an actual use. Expectation: none.
- Record the `bun fmt` findings (below) so a future feature can pick them up.

Out:
- Replacing Biome with `bun lint` (ignores `biome.json`, covers 74 TS files vs. Biome's 184,
  different rule semantics). Biome stays linter and formatter.
- Adopting `bun fmt` (investigation only).
- Pinning Bun; floating `1` stays.
- Dropping `typescript`.
- AOT compile (`bun build --compile --aot`) — later session; notes below.
- `fallow` — no Bun equivalent; unchanged.

## Design

**Type checking → `bun check` everywhere, keep `typescript`.** `bun check` follows TS 7.1
with no way to pin 7.0, so keeping the `typescript` devDep costs nothing and avoids breaking
anything that resolves it from `node_modules` (editors, tooling). No `package.json` script is
named `check`, so plain `bun check` runs the built-in. A future `check` script would shadow
it; use `bun check --no-script` if one is ever added. In the CI job, `bun check` must run
after `bun install --frozen-lockfile` like the current step, and the job name `typecheck`
stays (it's a required status check in the GitHub ruleset).

`bun check` runs TS 7.1 while the lockfile pins `typescript@7.0.2`, so the two can in
principle disagree. Before trusting it as the gate, a task step must prove it: confirm it
honours `tsconfig.json` (`strict`, `noUncheckedIndexedAccess`, `jsxImportSource`,
`types`) by introducing deliberate errors (including an unchecked-index case and one in a
`.tsx` file) and confirming a non-zero exit, then reverting; and compare its file coverage
(74 files) against `tsc --listFilesOnly`, including `test/` and `scripts/`.

**Dockerfile caching (gated on measured benefit).** The current layers already cache
dependencies on `package.json` + `bun.lock` (manifests are copied before `COPY . .`), so the
split's gain is unproven; adopt it only if a measured build shows a real benefit (e.g. cache
reuse across lockfile changes or faster rebuilds). Per the release notes, split each `bun install` into
`bun pm fetch` (populates the cache; layer keyed on `package.json` + `bun.lock`) followed by
`bun install --offline --frozen-lockfile`. In the runtime stage keep `--production`. Each stage needs its own `bun pm fetch` (caches aren't shared between
stages); check that `--production --offline` works against a cache that may contain dev
dependencies, and that the build stage's `postinstall` (htmx copy to
`public/js/htmx.min.js`, which the runtime stage `COPY`s) and `trustedDependencies` still run
under `--offline`. The exact flags/ordering come from the release notes; verify with a real `podman build` (CI's `docker-build-check` remains the real gate) rather than assuming, and confirm that a source-only change reuses the fetch
layer. If `bun pm fetch` doesn't behave as the notes describe, leave the Dockerfile
unchanged and record why.

**Breaking-change audit, findings** (grep + running suite):
- `Bun.serve` production-mode default: `dev:server` already passes `--hot`; `src/index.ts`
  sets no `development` option and Hono handles errors, so nothing relies on Bun's dev error
  page. Confirm during manual verification.
- `bun test`: no `.resolves`/`.rejects`; the only `toThrow` is on a sync call
  (`test/lib/ingest.test.ts:372`); `afterEach` is used in 3 files with one hook each, so
  reverse ordering is moot. Coverage isn't run in CI.
- `bun:sqlite`: no `rowid`/`oid` column names in `drizzle/` or `src/db`; app code uses
  drizzle's query builder (not `db.run("a; b")`), raw `sqlite.exec` only for two PRAGMAs and
  `sqlite.query("SELECT 1")` in the health route; `Date` values are bound through drizzle's
  timestamp mapping. Remaining check: drizzle-orm's bun-sqlite driver on SQLite 3.54.1 with a
  real migration run against a fresh DB (tests already run migrations and pass).

**`bun test --parallel` / `--check` evaluation.** Adopt `--parallel` only if it passes
repeatedly (run at least 3 times) with no flakiness and gives a meaningful wall-clock gain on
the 369-test suite; tests share SQLite files/in-memory DBs and env vars, so isolation is the
risk; also run it in a fresh container so shared-state flakiness doesn't first appear in CI. Adopt `--check` only if it can replace the separate `bun check` step with no loss; the
expectation is it doesn't (the spec keeps an explicit `bun check` for the `typecheck` job and
the Final verification list regardless), so default outcome is "not adopted, recorded".
Whatever is decided, record measurements in the task notes.

**`bun fmt` investigation (dry run on a throwaway repo copy):** 107 files change. 5 are TS:
`await import(...)` destructuring and one union-type placement — cosmetic Prettier-vs-Biome
differences. The rest: 92 Markdown (~3.5k changed lines; Biome's Markdown formatter is
disabled in `biome.json`), 9 JSON (7 are generated drizzle-kit snapshots/journal that
drizzle-kit rewrites), 1 HTML, 1 YAML. Adoption would need scoping to TS/TSX/CSS, excluding
`drizzle/`, and decisions on Biome's `organizeImports` and Tailwind handling. `bun fmt` reads
Prettier/oxfmt config and `[fmt]` in `bunfig.toml`, not `biome.json`.

**AOT handoff notes (not this scope):**
- `bun build --compile --aot` type-checks first and only builds for the host platform.
- Files read via `node:fs`/`Bun.file()` at runtime are NOT embedded (only an `--asset` flag
  is mentioned). Tubeshelf reads `public/`, `drizzle/` migrations and tailwind/htmx output
  from disk; all need an embedding story.
- Compiled binaries don't read `.env` or `bunfig.toml` by default; `docker-entrypoint.sh`
  (PUID/PGID remap, su-exec) and `docker-build-check` need rethinking.
- Vendor-reported Hono numbers: 9ms vs 22ms startup, 36 vs 56 MiB. Measure Tubeshelf itself.

**Verification.** Final step runs `bun test`, `bun run lint`, `bun check` (replacing
`bunx tsc --noEmit` in this very list) and `bun run fallow`. Manual verification: Claude
performs dev-server start, `/health`, an authenticated page via `scripts/dev-login.sh`, and
a fresh-DB migration run; a Docker build confirms the Dockerfile change. No browser-only
checks are expected since no UI changes.

## Open Questions

None.

Red-team retrospective (pass 1, independent subagent): no blocking issues; typecheck
reference list confirmed complete. Fixed in this spec: `bun check` vs pinned `typescript@7.0.2`
gate-proof step added; Dockerfile split made gated on measured benefit with per-stage fetch,
`--production --offline` and `postinstall` checks; `bun-types` target pinned to `^1.5.0` with
lockfile handling; PR-template wording and "leave historical docs" noted; stale-`bun-types`
caveat on prior verification and the "tooling-only" claim corrected; `--parallel` fresh-container
check added. Since all fixes were additive clarifications, no second full pass was run.
