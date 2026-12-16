---
status: implemented
created: 2026-12-16
---

# Hono 5 and Biome 2.6.11 Upgrade

## Context

Two Dependabot PRs need source changes before they can merge:

- **#74** bumps `hono` 4.13.23 → 5.0.2 (a **major**, and a runtime dependency). Its
  `typecheck` and `test` checks fail: `src/app.ts` imports `serveStatic` from `hono/bun`,
  which v5 removed (`error TS2307: Cannot find module 'hono/bun'`). `lint`, `fallow` and
  `docker-build-check` pass.
- **#72** bumps `@biomejs/biome` 2.6.10 → 2.6.11. Its `lint` check fails on one formatter
  diff: 2.6.11 wants the `CategoryResolution` union in `src/routes/channels.tsx:27` on a
  single line. Everything else passes.

This spec supersedes both, in one PR (same approach as
`docs/specs/035-biome-2-6-upgrade.md` and `docs/specs/036-fallow-3-50-upgrade.md`). #72 and
#74 should auto-close once `main` carries the new versions; if they don't, close them
manually with a pointer to this PR. Do not merge them.

Fallow #73 (3.53 → 3.57) was already merged separately; it is not part of this spec.

The hono bump changes a runtime dependency, so the merged result is release-worthy. The
user cuts the release manually after merge; the release is out of scope here.

## Scope

In:
- Add `@hono/bun` and change `src/app.ts` to import `serveStatic` from it.
- Bump `hono` to `^5.0.2` (`package.json` + `bun.lock`). The range installs the latest 5.x
  (5.0.3 at time of writing, which `@hono/bun` 1.0.2 is built against); record the resolved
  version in the task notes. Confirm with `bun install --frozen-lockfile`, which mirrors the
  Dockerfile and CI.
- Fix whatever `bunx tsc --noEmit` / `bun test` report as a result of v5's behaviour changes.
- Bump `@biomejs/biome` to `^2.6.11` and apply the formatter fix (`bun run lint:fix`).
- Manual verification of the hono-sensitive behaviour (below).

Out:
- Adopting new hono 5 features (`defineHandler`, JSX signals, etc.).
- Cutting the release.
- Any `biome.json` change, unless 2.6.11 turns out to need one (none expected; its new
  rules are nursery and off by default).

## Design

**Adapter first, then the major bump.** The hono 5 migration guide says the `@hono/*`
adapter packages also work with hono ≥ 4.13.9, so the `hono/bun` → `@hono/bun` swap can be
done and verified while still on 4.x. That separates "adapter moved" from "v5 behaviour
changed", so any failure after the bump is attributable to v5 itself. Task order follows:
add `@hono/bun` + swap import (still green on 4.x), then bump hono, then fix fallout.

**What the codebase already satisfies** (grepped in `src`):
- Other imports (`hono`, `hono/cookie`, `hono/csrf`, `hono/secure-headers`,
  `hono/http-exception`, `hono/jsx`, `hono/jsx/jsx-runtime`) stay in the `hono` package.
- `tsconfig.json` already has `moduleResolution: "bundler"`, which v5's ESM-only package
  requires.
- No use of removed APIs (`app.fire()`, `app.mount()`, `req.matchedRoutes`, `req.routePath`).
- The app only uses unsigned `getCookie`/`setCookie`/`deleteCookie`, so v5's signed-cookie
  signature change doesn't invalidate sessions. No `c.req.json()` calls either.

**v5 behaviour changes that could still bite** (migration guide `v4.13.x to v5.0.0`):
`c.req.query()` may return `undefined` values; non-`Error` throws now go to `onError`;
wildcard matching is now identical across routers; `c.json()` throws on non-serializable
values; JSX intrinsic-element attribute types are now `T | SignalLike<T>`. The typecheck and
test suite should surface the type-level ones; the manual checks cover the rest. Fixes are
minimal, narrowing types rather than restructuring code.

**Biome.** The only known diff is one type alias in `src/routes/channels.tsx`. `lint:fix`
resolves it; the task verifies the diff is limited to formatting (and re-checks that no
other file changed, since the CI log showed one failure but local state may differ).

**Dockerfile.** No change needed: it installs with `bun install --frozen-lockfile`, and its
`COPY` allowlist already includes the files `serveStatic` serves. `@hono/bun` adds no
runtime dependencies and its peer range (`hono >=4.13.9 || ^5.0.0-0`) covers both steps.

**Container.** The devcontainer must be recreated (`devcontainer up --docker-path podman
--workspace-folder .`) before any bun command runs; bumps go through the project's own Bun
so `bun.lock` is regenerated consistently.

**Manual verification** (run against the dev server once on hono 5):
- *Claude via `curl` inside the container* (cookie jar from `scripts/dev-login.sh`): login
  succeeds and sets the session cookie; `/queue`, `/continue-watching`, `/channels`, `/categories`,
  `/ignore-rules` return 200 authenticated and redirect to login unauthenticated; static
  files `/css/*`, `/js/*`, `/icons/*` and `/manifest.json` return 200 with sane content
  types (the `serveStatic` swap); a state-changing POST without a valid origin is rejected
  by the app's `csrfCheck` (`src/lib/auth.ts`, built on `hono/csrf`); `/healthz` responds; logout clears the cookie.
- Also `curl -I` on `/manifest.json` (the only `serveStatic({ path })` form, with no existing
  test), one real file each under `/icons/` and `/css/`, and a traversal attempt
  (`curl --path-as-is /js/../../package.json`) that must not return 200. Existing tests in
  `test/app.test.ts` already cover `/healthz`, `/js/app.js` and the onError 500 path; the
  `curl` pass adds a real-server check and content types.
- *User in a browser:* HTMX partial swaps on categories, ignore rules, queue and subscribe;
  login/logout flow; page styling and icons load; nothing logs errors in the server output.

## Open Questions

None.

Red-team retrospective:
- Pass 1 (self-review): checked verification URLs against the real route table; fixed
  `/watching` -> `/continue-watching`, generic "health route" -> `/healthz`, and noted CSRF
  goes through the app's own `csrfCheck` wrapper.
- Pass 2 (independent subagent): confirmed all import paths, `@hono/bun` compatibility
  (peer range, `serveStatic` option parity), no use of removed v5 APIs, the biome diff
  claim, and that CI/Dockerfile need no change. Findings were low-severity only: hono 5.0.3
  already exists (spec now says the range resolves to latest 5.x and to record the version),
  `/manifest.json` and traversal checks were missing from verification (added), and the
  Dockerfile conclusion wasn't stated (added). The `moduleResolution: "bundler"` claim was
  already verified by grep (`tsconfig.json:14`).
