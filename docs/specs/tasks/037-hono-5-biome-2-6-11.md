# Tasks: Hono 5 and Biome 2.6.11 Upgrade
Spec: docs/specs/037-hono-5-biome-2-6-11.md
Generated: 2026-12-16

All commands run via `devcontainer exec` (see CLAUDE.md). Run
`devcontainer up --docker-path podman --workspace-folder .` first so the container is
current. Order matters: swap the adapter while still on hono 4.x, then bump hono, so any
failure after the bump is attributable to v5 itself.

- [x] 1. Add `@hono/bun` and swap the import (still on hono 4.x) — run `bun add @hono/bun`
  in the devcontainer (do not touch the `hono` version yet), then in `src/app.ts` change
  `import { serveStatic } from "hono/bun";` to `import { serveStatic } from "@hono/bun";`
  (keep Biome's import ordering; run `bun run lint:fix` if it complains). Grep `src` and
  `test` for any other `hono/bun` import and swap those too. — done when: `bun test` and
  `bunx tsc --noEmit` are clean on hono 4.13.x, `grep -rn "hono/bun" src test` returns
  nothing, and `git diff --stat` shows only `package.json`, `bun.lock`, `src/app.ts` (plus
  any other swapped file).

- [x] 2. Bump hono to 5 — in `package.json` change `hono` from `^4.13.23` to `^5.0.2`, run
  `bun install` to regenerate `bun.lock`, then `bun install --frozen-lockfile` to confirm
  it mirrors the Dockerfile/CI. Record the resolved hono version (expected 5.0.3) in a note
  under this step. Do not fix failures yet. — done when: `bunx tsc --noEmit` and `bun test`
  have been run and their failures (if any) are listed in a note under this step;
  `--frozen-lockfile` succeeds.

  Note: resolved hono 5.0.3; `bun install --frozen-lockfile` succeeds. `bunx tsc --noEmit`
  clean (no errors) and `bun test` 369 pass / 0 fail on hono 5, so step 3 has nothing to fix.

- [x] 3. Fix v5 fallout — resolve whatever step 2's `bunx tsc --noEmit` / `bun test` report
  (spec "v5 behaviour changes": `c.req.query()` possibly `undefined`, non-`Error` throws
  going to `onError`, `c.json()` on non-serializable values, JSX attribute types now
  `T | SignalLike<T>`). Minimal fixes only: narrow types, don't restructure; no new hono 5
  features. If step 2 reported nothing, mark this step done with a note saying so. — done
  when: `bunx tsc --noEmit` and `bun test` are clean.

  Note: nothing to fix. Step 2 reported no failures; re-ran `bunx tsc --noEmit` (clean) and
  `bun test` (369 pass / 0 fail) on hono 5.0.3.

- [x] 4. Bump Biome and apply the formatter fix — in `package.json` change
  `@biomejs/biome` from `^2.6.10` to `^2.6.11`, run `bun install`, then
  `bun run lint:fix`. Expected diff: the `CategoryResolution` union in
  `src/routes/channels.tsx:27` collapsing to one line. Do not change `biome.json` unless
  2.6.11 demonstrably requires it. — done when: `bun run lint` is clean and
  `git diff` of source files (excluding `package.json`/`bun.lock`) from this step is
  formatting-only; list any file other than `src/routes/channels.tsx` that changed in a note.

  Note: `bun run lint` clean on Biome 2.6.11; only `src/routes/channels.tsx` changed (the
  `CategoryResolution` union collapsed to one line); no other source files touched.

- [x] 5. Manual verification, Claude-performed — start the dev server in the container, run
  `scripts/dev-login.sh` (cookie jar at `/tmp/tubeshelf-dev-cookies.txt`), and curl from
  inside the container: login sets the session cookie; `/queue`, `/continue-watching`,
  `/channels`, `/categories`, `/ignore-rules` return 200 with the cookie and redirect to
  login without; `curl -I` on `/manifest.json`, one real file under `/icons/`, one under
  `/css/` and `/js/app.js` return 200 with sane content types;
  `curl --path-as-is http://localhost:3000/js/../../package.json` does not return 200; a
  state-changing POST without a valid Origin is rejected by `csrfCheck`; `/healthz`
  responds; logout clears the cookie. Stop the dev server afterwards (PID scan per
  CLAUDE.md). — done when: every check matches expectations, with results noted under this
  step.

  Note: all checks matched on hono 5.0.3. Login 302 and sets `session` cookie; `/queue`,
  `/continue-watching`, `/channels`, `/categories`, `/ignore-rules` 200 with cookie, 302 to
  `/login?from=...` without. `/manifest.json` (application/json), `/icons/icon-192.png`
  (image/png), `/css/tailwind.css` (text/css), `/js/app.js` (text/javascript), `/healthz`
  all 200. `--path-as-is /js/../../package.json` returned 302 (to login, not 200). POST
  `/logout` without Origin and with a foreign Origin both 403 (`csrfCheck`). Logout with a
  valid Origin 302 and `session=; Max-Age=0`; `/queue` afterwards 302. Dev server stopped.

- [x] 6. [user] Manual verification in a browser — with the dev server running
  (`devcontainer exec --docker-path podman --workspace-folder . bun run dev`, open
  http://localhost:3000 via the editor's forwarded port), log in as `admin` /
  `dev-password-change-me`; check: HTMX partial swaps on /categories, /ignore-rules,
  /queue and the subscribe form on /channels; logout then login again; page styling and
  icons load; server output shows no errors. Report back. — done when: the user confirms
  all of these work.
  Note: user confirmed all browser checks passed (2026-12-16).

- [x] 7. [push] Final verification, flip spec to implemented, open the PR — run `bun test`,
  `bun run lint`, `bunx tsc --noEmit`, and `bun run fallow` clean across the repo; set
  `docs/specs/037-hono-5-biome-2-6-11.md` frontmatter to `status: implemented`. Draft the
  PR (summary + test plan; note it supersedes Dependabot PRs #72 and #74, which should
  auto-close after merge, else the user closes them manually; mention the user cuts the
  release manually after merge; end with the Claude Code attribution line) per CLAUDE.md's
  git workflow: check this step's box *before* pushing, commit, then ask whether the user
  is pushing or Claude should; never merge. — done when: all four commands are green, spec
  is `implemented`, this file is fully checked, and the PR is open (or the user has been
  handed the push/PR command).
