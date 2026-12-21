# Tasks: Bun 1.5 Adoption
Spec: docs/specs/038-bun-1-5-adoption.md
Generated: 2026-12-21

All commands run via `devcontainer exec` (see CLAUDE.md). Run
`devcontainer up --docker-path podman --workspace-folder .` first, and confirm
`devcontainer exec --docker-path podman --workspace-folder . bun --version` prints 1.5.x
(if not, `podman stop` the container and rerun `up`). Record measurements and decisions as
notes under the relevant step. Order: bump types, prove `bun check`, then switch the gate
over, then Dockerfile, then the evaluations.

- [x] 1. Bump `bun-types` — run `bun update bun-types` in the devcontainer so `package.json`
  reads `"bun-types": "^1.5.0"` (edit by hand and `bun install` if `update` doesn't move the
  range) and `bun.lock` is regenerated; keep `tsconfig.json`'s `types: ["bun-types"]`
  unchanged unless it breaks. Then run `bun install --frozen-lockfile` to confirm it mirrors
  CI/Docker. — done when: `bun test` (expect 369 pass), `bun run lint` and `bunx tsc --noEmit`
  are clean with the new types, `--frozen-lockfile` succeeds, and `git diff --stat` shows
  only `package.json` and `bun.lock` (plus any file needing a type fix, noted here).
  Note: bun-types 1.4.5 -> 1.5.0 (container Bun 1.5.0); 369 pass, lint and tsc clean,
  `--frozen-lockfile` ok, diff only `package.json` + `bun.lock`; no type fixes needed.

- [x] 2. Prove `bun check` can be the typecheck gate — (a) run `bun check` clean (expect 74
  files, exit 0); (b) compare coverage with `bunx tsc --noEmit --listFilesOnly` filtered to
  project files (non-`node_modules`), confirming `src/`, `test/` and `scripts/` files are all
  covered by `bun check`; (c) introduce deliberate errors, one at a time, and confirm
  `bun check` exits non-zero for each, reverting after every one: a type mismatch in a `src`
  `.ts` file, an unchecked-index access (`noUncheckedIndexedAccess`, e.g. `const x:
  string = arr[0]` on a `string[]`), an error in a `.tsx` file (e.g. wrong JSX prop type,
  exercising `jsxImportSource`), and a type error in a `test/` file; (d) confirm a plain
  `bun check` runs the built-in (no `check` script in `package.json`). — done when: results
  of a–d are noted under this step, all deliberate errors are reverted, and `git status`
  shows no source changes. If `bun check` fails any of these, stop, record why, and leave
  the gate on `bunx tsc --noEmit` (skip step 3's replacements and tell the user).
  Note: (a) `bun check` exit 0, "No type errors in 74 files". (b) `tsc --listFilesOnly`
  minus `node_modules` = 74 project files (43 `src`, 27 `test`, 1 `scripts`, `drizzle.config.ts`,
  2 `public/js`), matching `bun check`'s 74 count. (c) each deliberate error made `bun check`
  exit 1 with the expected TS error, reverted after each: type mismatch in `src/lib/auth.ts`
  (TS2322); `const x: string = arr[0]` on `string[]` (TS2322 `string | undefined`);
  `.tsx` bad JSX props in `src/routes/auth.tsx` (2x TS2322, so `jsxImportSource` works);
  type mismatch in `test/app.test.ts` (TS2322). (d) `package.json` has no `check` script, so
  `bun check` runs the built-in. `git status` clean afterwards. Gate switch in step 3 is OK.

- [x] 3. Switch the gate to `bun check` — replace `bunx tsc --noEmit` with `bun check` in:
  `.github/workflows/pr.yml` (the `typecheck` job's last step; keep the job name `typecheck`
  and the preceding `bun install --frozen-lockfile`), `CONTRIBUTING.md` ("Running checks
  locally" block), `.github/pull_request_template.md` (checkbox becomes
  "`bun check` passes"), and `CLAUDE.md`'s "Final verification" section (the list becomes
  `bun test`, `bun run lint`, `bun check`, **and `bun run fallow`**). Do not touch older
  specs or `docs/specs/tasks/*` (other than this file), and keep the `typescript`
  devDependency. — done when: `grep -rn "tsc --noEmit" .github CONTRIBUTING.md CLAUDE.md`
  returns nothing, `bun check` is clean, and `git diff --stat` shows only those four files.

- [x] 4. Dockerfile `bun pm fetch` layering (gated on measured benefit) — first measure the
  baseline: with podman, `podman build -t tubeshelf-base .` from a clean cache, then
  a source-only change (touch a file under `src/`) rebuild, then a rebuild after changing
  `bun.lock` only in a trivial way if feasible; note times and which layers were cached.
  Then in both stages replace `RUN bun install --frozen-lockfile` (runtime stage:
  `... --production`) with `RUN bun pm fetch` followed by
  `RUN bun install --offline --frozen-lockfile` (runtime: add `--production`); each stage
  needs its own fetch. Rebuild and check: the build stage's `postinstall` still produces
  `public/js/htmx.min.js` (the runtime stage `COPY`s it; the build must succeed), `trustedDependencies`
  still run, `--production --offline` works, `apk add shadow su-exec` still works on
  `oven/bun:1-alpine`, and a source-only change reuses the fetch layer. Run the built image
  briefly (`podman run`, check `/healthz` via `podman exec` or logs) if practical.
  — done when: either the Dockerfile is changed and measurements show a real benefit with
  the build passing, or the Dockerfile is left unchanged (revert any edits) with the reason
  recorded in a note here. If the benefit is marginal, prefer leaving it unchanged.
  Note: Dockerfile left unchanged. Baseline (podman 6.2.1, built from a temp copy with
  `docker.io/` prefixed on `FROM` because podman can't resolve short names without a TTY):
  cold build 25.8s; no-change rebuild 3.5s (all layers cached); source-only change (`src/`
  edit) 5.4s with both `bun install` layers cached (build stage reruns only `COPY . .` +
  `css:build`). Source-only changes already reuse the install layers. A `bun pm fetch` layer
  is keyed on the same inputs (`package.json` + `bun.lock`) as `bun install`, so it is
  invalidated exactly when `install` is; splitting it adds a layer per stage with no
  cache-hit gain. No measurable benefit, so no change and no rebuild of a modified variant.

- [x] 5. Evaluate `bun test --parallel` and `bun test --check` — run `bun test` (serial)
  3 times and `bun test --parallel` at least 3 times, noting wall-clock for each and any
  failures; run `--parallel` at least once in a fresh container (`podman stop` the
  container, rerun `devcontainer up`, then run) so shared-state flakiness surfaces. Check
  whether `bun test --check` could replace the separate `bun check` step with no loss.
  Adopt `--parallel` (change `package.json` `test` script and docs only if it needs
  changing) only if it passes every run with no flakiness and gives a meaningful speedup;
  adopt `--check` only if it fully replaces `bun check`. — done when: measurements and an
  adopted/not-adopted decision for each flag are recorded in a note here (expected default:
  `--check` not adopted), and any adopted change is applied with `bun test` clean.
  Note: Serial `bun test` x3: 4.8s, 5.0s, 4.5s (369 pass each). `bun test --parallel` x3:
  2.14s, 2.13s, 2.15s, plus 2 more in a fresh container (after `podman stop` + `up`): 2.14s,
  2.19s; all 5 runs 369 pass, 0 fail, no flakiness. `--parallel` NOT adopted: it is a clean
  ~2.2x speedup but only ~2.7s absolute on a ~5s suite, CI's `bun test` runner core count is
  unknown (gain likely smaller, isolation risk unmeasured there), and `package.json`/CI
  needing no change keeps the diff minimal; revisit if the suite grows. `--check` NOT
  adopted: it type-checks only the test files and what they import, so it would not cover
  `scripts/`, `drizzle.config.ts` or `public/js` that `bun check` covers (74 files); it is
  not a full replacement. Tree unchanged except this note.

- [x] 6. Look for other real-fit 1.5 APIs and record the `bun fmt` findings — skim the
  1.5.0 release notes (https://bun.com/blog/release-notes/bun-v1.5.0) against
  `src/db`, `src/index.ts` and the test setup for an actual use of new features (e.g.
  `bun:sqlite` `db.function`/hooks); adopt only with a concrete use. Confirm the spec's
  "Design → `bun fmt` investigation" paragraph is the complete record of the fmt findings
  (no separate doc needed). — done when: a note here states what was considered and that
  nothing was adopted (or what was adopted, with `bun test` clean).
  Note: Considered against the 1.5.0 release notes: `bun:sqlite` `db.function`/`db.aggregate`
  and `onInsert`/`onUpdate`/`onDelete` hooks (`src/db/client.ts` only sets two PRAGMAs and
  hands the handle to drizzle; no SQL-callable JS functions or row-change hooks are needed);
  `Bun.serve` HTTP/2, WebSocket backpressure (`src/index.ts` is plain HTTP `fetch: app.fetch`,
  no TLS or WebSockets); `bun test` vitest-compat, jsdom/happy-dom, `--isolate=modules`,
  `--files-from` (suite is already ~5s with no DOM tests; `--parallel` was evaluated in step 5);
  `Promise.allKeyed()` and `bun compile` (the latter is the out-of-scope AOT handoff). Nothing
  adopted; no code changes. The spec's "Design -> `bun fmt` investigation" paragraph is the
  complete fmt record (107 files, scoping, config caveats); no separate doc needed.

- [x] 7. Manual end-to-end verification (Claude performs directly) — in the devcontainer:
  (a) start a fresh DB (throwaway `DATABASE_PATH`/equivalent env from
  `.devcontainer/devcontainer.json`, or delete the dev DB only if it is disposable; inspect
  first) and run the app so drizzle migrations apply on SQLite 3.54.1; check tables exist
  via a `bun:sqlite` script file (not `bun -e`); (b) start the dev server
  (`bun run dev:server`), `curl http://localhost:3000/healthz` (or `/health`; use whichever
  route exists) from inside the container; (c) `scripts/dev-login.sh`, then `curl -b
  /tmp/tubeshelf-dev-cookies.txt` `/queue` and `/channels` return 200; (d) force an error
  path if easy (e.g. a request that triggers Hono's `onError`) and confirm the response is
  Hono's, not Bun's dev error page (the `Bun.serve` production-mode default change);
  (e) stop the dev server by PID per CLAUDE.md and delete any temp scripts/rows. — done
  when: all checks match expectations, with results noted here. No browser check is needed
  (no UI changes).
  Note: (a) Throwaway DB via `DB_FILE_NAME=/tmp/v038/t.db` (dev DB untouched): migrations
  applied on SQLite 3.54.1; tables present: categories, ignore_rules, sessions, subscriptions,
  users, videos, youtube_channels (+ `__drizzle_migrations`, `sqlite_sequence`). (b)
  `bun run dev:server` started cleanly; `/healthz` 200. (c) `dev-login.sh` ok; `/queue` 200,
  `/channels` 200. (d) A temp script ran `buildApp()` plus a throwing `/boom` route under
  `Bun.serve` (authenticated): got Hono's `onError` plain-text `500` and the app's logger
  line, not Bun's dev error page. (e) Servers stopped by PID; temp scripts, DB and cookie
  jar deleted; `git status` clean apart from this note.

- [x] 8. [push] Final verification, flip spec to implemented, open the PR — run `bun test`,
  `bun run lint`, `bun check`, and `bun run fallow` clean across the repo; set
  `docs/specs/038-bun-1-5-adoption.md` frontmatter to `status: implemented`. Draft the PR
  (summary + test plan; mention the Dockerfile outcome and `--parallel`/`--check`
  decisions, that Bun floats on `1` so no pin changed, and that cutting a release is the
  user's call after merge; end with the Claude Code attribution line) per CLAUDE.md's git
  workflow: check this step's box *before* pushing, commit, then ask whether the user is
  pushing or Claude should; never merge. — done when: all four commands are green, spec is
  `implemented`, this file is fully checked, and the PR is open (or the user has been handed
  the push/PR command).
