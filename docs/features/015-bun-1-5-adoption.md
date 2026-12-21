---
status: promoted
promoted_to: docs/specs/038-bun-1-5-adoption.md
created: 2026-12-21
---

# Bun 1.5 Adoption

## Problem / Motivation

Bun 1.5.0 shipped 2026-12-18
([release notes](https://bun.com/blog/release-notes/bun-v1.5.0)). Tubeshelf never pins Bun
(`oven/bun:1` in the Dockerfile and devcontainer, `bun-version: "1"` in every CI job), so
dev, CI and the next production image build are already on 1.5. Two things follow: confirm
none of 1.5's breaking changes bite us, and decide which of its new built-ins (type checker,
linter, formatter, Docker caching helpers) are worth adopting.

Verified in a recreated devcontainer on Bun 1.5.0: `bun test` 369 pass / 0 fail,
`bun run lint` (Biome) clean, `bunx tsc --noEmit` clean, `bun check` clean (74 files,
~0.4s).

## Firm Scope

- Audit Tubeshelf against 1.5's breaking changes (see Resolved Decisions for findings so
  far) and fix whatever turns up.
- Bump `bun-types` (`^1.4.5` → `^1.5.x`) and keep `tsconfig.json`'s `types: ["bun-types"]`
  working.
- Replace `bunx tsc --noEmit` with `bun check` in the CI `typecheck` job, `CONTRIBUTING.md`
  and `CLAUDE.md`'s "Final verification" list. Keep the `typescript` devDependency.
- Dockerfile: adopt the release notes' `bun pm fetch` + `bun install --offline
  --frozen-lockfile` layer-caching pattern in both stages. Verify the `oven/bun:1-alpine`
  base (now Alpine 3.24) still provides `shadow`/`su-exec` and that `docker-build-check`
  passes.
- Evaluate `bun test --parallel` and `bun test --check` (speed gain vs. isolation risk;
  whether `--check` could replace a separate typecheck step). Adopt only if clearly worth it.
- Look for any new 1.5 API that is a real fit (e.g. `bun:sqlite` `db.function`/hooks);
  adopt only if there is an actual use. Expectation: none.

## Nice-to-have / Stretch Scope

- Record the `bun fmt` scope/lift findings (below) in the spec so a future feature can pick
  them up.

## Explicitly Out of Scope

- Replacing Biome with `bun lint` (it ignores `biome.json`, covers only the 74 TS files
  vs. Biome's 184, and uses ESLint/oxlint rule semantics). Biome stays the linter and
  formatter.
- Adopting `bun fmt` — investigation only here; adoption would be its own feature/spec.
- Pinning Bun to a specific version. Floating `1` stays.
- Dropping the `typescript` devDependency.
- AOT compile (`bun compile` / `bun build --compile --aot`) — separate later session; see
  the handoff notes below.
- `fallow` — no Bun equivalent; unchanged.

## Related Specs / Code

- `docs/specs/037-hono-5-biome-2-6-11.md`, `035-biome-2-6-upgrade.md`,
  `036-fallow-3-50-upgrade.md` — recent tooling-upgrade specs, same shape of work.
- `docs/specs/026-fallow-adoption.md` — why `fallow` has `typeAware` off.
- `.github/workflows/pr.yml` (`typecheck` job), `Dockerfile`, `.devcontainer/devcontainer.json`,
  `package.json`, `tsconfig.json`, `CONTRIBUTING.md`, `CLAUDE.md` (Final verification).
- `src/index.ts` — `Bun.serve({ port: 3000, fetch: app.fetch })`, no `development` option.

## Open Questions

None.

## Resolved Decisions

- **Type checking → `bun check` everywhere, keep the `typescript` devDep.** CI, CONTRIBUTING
  and CLAUDE.md all switch; the dep stays for editors/tooling. Why: `bun check` follows
  TS 7.1 with no way to pin 7.0, so keeping `typescript` costs nothing and avoids breaking
  anything that resolves it from `node_modules`. No `package.json` script is named `check`,
  so plain `bun check` runs the built-in (a future `check` script would shadow it; use
  `--no-script` if one is ever added).
- **`bun fmt` → investigate only.** Findings recorded below; adoption is a separate feature.
- **Bun pinning → keep floating `1`.** Why: matches the deliberate current choice; this
  spec only verifies compatibility.
- **Extras in scope:** Dockerfile `bun pm fetch` caching, `bun test --parallel`/`--check`
  evaluation, and a look for fitting new APIs.
- **Breaking-change audit, findings so far** (grep + running suite):
  - `Bun.serve` production-mode default: `dev:server` already passes `--hot`; `src/index.ts`
    sets no `development` option and Hono handles errors, so nothing relies on Bun's dev
    error page. Still verify during manual verification.
  - `bun test`: no `.resolves`/`.rejects` anywhere; the only `toThrow` is on a sync call
    (`test/lib/ingest.test.ts:372`); `afterEach` is used in 3 files with one hook each, so
    reverse ordering is moot. Coverage isn't run in CI.
  - `bun:sqlite`: no `rowid`/`oid` column names in `drizzle/` or `src/db`; app code uses
    drizzle's query builder (`.run()` on builder statements, not `db.run("a; b")`), raw
    `sqlite.exec` only for two PRAGMAs and `sqlite.query("SELECT 1")` in the health
    route; `Date` values are bound through drizzle's timestamp mapping, not directly.
    Remaining check: confirm drizzle-orm's bun-sqlite driver on SQLite 3.54.1 with a real
    migration run (tests already run migrations and pass).
- **`bun fmt` investigation (dry run on a throwaway copy of the repo):** 107 files change.
  5 are TS: all `await import(...)` destructuring and one union-type placement — cosmetic
  Prettier-vs-Biome differences. The rest are 92 Markdown files (~3.5k changed lines; Biome's
  Markdown formatter is disabled in `biome.json`), 9 JSON (7 are generated drizzle-kit
  snapshots/journal that drizzle-kit rewrites), 1 HTML, 1 YAML. Any adoption would need
  scoping to TS/TSX/CSS and excluding `drizzle/`, plus a decision about what happens to
  Biome's `organizeImports` and Tailwind handling. `bun fmt` reads Prettier/oxfmt config and
  `[fmt]` in `bunfig.toml`, not `biome.json`.

## AOT handoff notes (for the later session, not this scope)

- `bun compile` / `bun build --compile --aot` type-checks first and only builds for the host
  platform (no cross-compile for AOT).
- Files read via `node:fs`/`Bun.file()` at runtime are NOT embedded; the notes mention only
  an `--asset` flag with no detail. Tubeshelf reads `public/`, `drizzle/` migrations, and
  tailwind/htmx output from disk — all need an embedding story.
- Compiled binaries don't read `.env` or `bunfig.toml` by default; `docker-entrypoint.sh`
  (PUID/PGID remap, su-exec) and the `docker-build-check` job need rethinking.
- Vendor-reported Hono numbers: 9ms vs 22ms startup, 36 vs 56 MiB. Measure Tubeshelf itself.
