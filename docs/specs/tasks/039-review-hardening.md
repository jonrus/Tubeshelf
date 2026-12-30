# Tasks: Review Hardening
Spec: docs/specs/039-review-hardening.md
Generated: 2026-12-30

All commands run via `devcontainer exec` (see CLAUDE.md); run
`devcontainer up --docker-path podman --workspace-folder .` first. Work on the
`spec/review-hardening` branch. Read the matching Design item in the spec before each step;
"item N" below means that item. Every code step includes its tests, and is done only when
`bun test`, `bun run lint` and `bun check` are clean.

- [x] 1. Lockout gate (item 1, server side) — in `src/lib/auth.ts`, add a module-level
  `Set<string>` of usernames being checked and widen `attemptLogin`'s reason to
  `"invalid" | "locked" | "busy"`. After the user lookup and the `locked` check: return
  `busy` if the submitted username is in the set, else add it and remove it in a
  `finally`. The gate applies to unknown usernames too (the `!user` dummy-verify path), and
  there must be no `await` between function entry and the `add`. Remove the post-verify
  `fresh` re-read. In `src/routes/auth.tsx`, show "Another sign-in is in progress, try
  again." (status 401) for `busy`. Tests in `test/lib/auth.test.ts`: many concurrent calls
  with wrong passwords plus the right one — exactly one is evaluated, the rest are `busy`;
  the gate is released after success, after failure and after a thrown
  `Bun.password.verify` (spy on it); concurrent unknown usernames get `busy` too. One
  route test in `test/routes/auth.test.ts` for the message. — done when: those tests and
  the existing lockout tests pass.

- [x] 2. Login form double-submit guard (item 1, last bullet) — in
  `src/views/login-page.tsx`, add `data-disable-on-submit` to the form and load
  `/js/app.js` and `/js/pageshow-reload.js` with `defer`. Update the "Watching page only"
  comment in `public/js/pageshow-reload.js` and the "Loaded by Layout" comment in
  `public/js/app.js`. Test in `test/routes/auth.test.ts`: `GET /login` renders the
  attribute and both script tags. — done when: the test passes, including the existing
  no-inline-script test in `test/app.test.ts`.

- [x] 3. Recovery restart clears the lockout (item 2) — in
  `applyRecoveryPasswordFromEnv` (`src/lib/auth.ts`), reset `failedLoginAttempts` to 0 and
  `lockedUntil` to null on the hash-changing path and on the "already matches" early
  return (which must still leave the hash and sessions alone). In `docs/DEPLOYMENT.md`
  ("Choosing or recovering a password") and the `AUTH_RECOVERY_PASSWORD` comment in
  `.env.example`, say that restarting with the variable set also unlocks a locked account.
  Tests in `test/lib/auth.test.ts`: a locked admin is unlocked on both paths. — done when:
  tests pass and both docs say so.

- [x] 4. Open redirect (item 3) — in `safeRedirectTarget` (`src/lib/auth.ts`), also require
  `from` to start with `/`, not with `//`, and to contain no `/[\x00-\x1f\x7f]/` character
  (add a `biome-ignore` with a reason if lint objects). Keep the origin check and keep
  returning the raw string, never the parsed `pathname`. Tests: `http:evil.example`,
  `http:/evil.example`, `//evil.example`, `/\evil.example`, `/\t/evil.example`, `/a\nb`,
  `/a\r\nb` give `/queue`; `/watched?category=3` is returned unchanged. — done when: tests
  pass.

- [x] 5. Return target for state-changing requests (item 4) — rewrite `buildLoginRedirect`
  (`src/lib/auth.ts`): a GET or HEAD without `HX-Request` keeps using the request URL.
  Otherwise use `pathname + search` of `HX-Current-URL` (when `HX-Request` is set) or
  `Referer` (when not), ignoring the header's host; if the header is missing or
  unparseable, return plain `/login`. An HTMX GET follows the HTMX rule. Both the 302 and
  the `HX-Redirect` 401 responses use it. Tests: HTMX POST and HTMX GET use
  `HX-Current-URL`; a plain POST uses `Referer`; both give `/login` with the header absent
  or garbage; an ordinary GET is unchanged. — done when: tests pass.

- [x] 6. Request body limit (item 5) — in `src/app.ts`, add `bodyLimit` from
  `hono/body-limit` with `maxSize: 64 * 1024`, directly after `secureHeaders`. Tests in
  `test/app.test.ts`: an oversized `POST /login` (with a trusted `Origin`) returns 413 with
  the security headers, both with a `Content-Length` header and as a streamed body without
  one; a normal login still works. — done when: tests pass.

- [x] 7. `?from=` prototype keys (item 6) — in `resolveReturnTarget`
  (`src/routes/queue.tsx`), replace `from in RETURN_VIEWS` with
  `Object.hasOwn(RETURN_VIEWS, from)`. Test in `test/routes/queue.test.ts`:
  `/watching/:id?from=toString`, `=constructor` and `=__proto__` return 200. — done when:
  tests pass.

- [x] 8. Log feed failures (item 7) — in `src/lib/rss.ts`, every path where
  `fetchChannelFeed` returns null logs exactly one `logger.warn` with the URL: non-2xx
  (include status), network error / timeout / mid-stream read error (include `err`),
  `!res.body` in `readCappedBody`, no `feed` element, and missing or empty title. Leave the
  size-cap and invalid-XML warnings as they are (no double logging). No retry or backoff.
  Tests in `test/lib/rss.test.ts`: exactly one warn for non-2xx, network error and a
  titleless document. — done when: tests pass.

- [x] 9. Index on `videos` (item 8) — in `src/db/schema.ts` add
  `index("videos_channel_status_published_idx").on(t.channelId, t.status, t.publishedAt)`,
  then `bun run db:generate` and commit the new `drizzle/` files (the SQL must be a single
  `CREATE INDEX`). Then check plans: a throwaway script migrates a `:memory:` DB and runs
  `EXPLAIN QUERY PLAN` on the SQL of the uncursored queue query and a queue cursor page
  (`src/routes/queue.tsx`), the queue and category counts (`src/lib/nav-counts.ts`,
  `src/lib/categories.ts`), the per-channel count on `/channels`
  (`src/routes/channels.tsx`), the newest-video lookup in `applyFeedToChannel`
  (`src/lib/ingest.ts`), and the continue-watching, watched, ignored and nav status counts.
  Expected results are listed in item 8. Delete the script. — done when: the migration
  exists, tests pass, and the observed plans are noted under this step. If a plan differs
  from item 8, stop and tell the user.

  Observed (2026-12-30, `:memory:` DB, SQL captured from the running code, before and
  after `drizzle/0007_green_fixer.sql`):
  - Uncursored queue (newest, oldest, category), queue count, category count and the
    `/channels` per-channel count: `videos_channel_status_published_idx (channel_id=? AND
    status=?)` (was `videos_status_created_idx`).
  - Newest-video lookup: `videos_channel_status_published_idx (channel_id=?)` plus a temp
    B-tree for the sort (was `SCAN videos`).
  - Queue cursor pages: still `MULTI-INDEX OR` on `videos_status_published_idx`; only the
    order of the two later lookups (`youtube_channels`, `subscriptions`) swapped.
  - Continue-watching, watched, ignored (each with and without a cursor) and the
    single-status nav counts: unchanged.

- [x] 10. HTMX error banner (item 9, "Banner") — in `src/views/layout.tsx`, add a banner
  with `role="alert"`, the `hidden` attribute, `fixed` positioning, a z-index above `z-50`,
  the text "Something went wrong. Reload the page and try again." and a `type="button"`
  Dismiss button. In `public/js/app.js` (delegated or null-guarded), remove `hidden` on
  `htmx:responseError`, `htmx:sendError` and `htmx:timeout`, and set it again on Dismiss.
  No inline scripts or styles. Test: a rendered page contains the hidden banner. — done
  when: the test and the no-inline test pass.

- [x] 11. Scroll loader Retry (item 9, "Scroll loader"; needs step 10) — in
  `LoadMoreSentinel` (`src/views/queue-list.tsx`), add `data-load-more` to the div, put
  "Loading more…" in its own element, and add a `hidden` `type="button"` **Retry** button
  with `hx-get` (same URL), `hx-target="closest [data-load-more]"`, `hx-swap="outerHTML"`
  and `hx-disabled-elt="this"`, styled like the card's secondary buttons. In
  `public/js/app.js`: when a `responseError` / `sendError` / `timeout` comes from an element
  matching `closest("[data-load-more]")`, unhide the button and hide the text, and do not
  show the banner; on `htmx:beforeRequest` inside `[data-load-more]`, swap them back. Test
  in `test/routes/queue.test.ts`: a list with more than one page renders the sentinel with
  its hidden Retry button. — done when: the tests pass.

- [x] 12. Dependency advisory (item 10) — run `bun audit fix`, then
  `bun install --frozen-lockfile`. — done when: `source-map-js` is 1.2.2 in `bun.lock`,
  `git diff --stat` shows only `bun.lock`, and `bun audit` reports only the `esbuild`
  advisory (accepted; no `overrides`). If it changes or reports anything else, stop and
  tell the user.

- [x] 13. Pin GitHub Actions (item 11) — replace every `uses: owner/action@vN` in
  `.github/workflows/pr.yml` and `release.yml` with `@<full commit SHA> # vX.Y.Z`, the
  current release within that same major. Find the release with
  `gh api repos/<owner>/<repo>/releases` and its commit with
  `gh api repos/<owner>/<repo>/commits/vX.Y.Z --jq .sha` (run `gh` on the host). Do not
  rename jobs or change majors. — done when: every `uses:` line has a 40-character SHA and
  a version comment, each SHA matches its tag, and both files still parse as YAML.

- [x] 14. Manual verification, Claude performs directly — in the devcontainer, run the dev
  server against a throwaway DB (`DB_FILE_NAME` under `/tmp`; leave the dev DB alone) and
  check with `curl`: (a) parallel wrong-password `POST /login` requests give one "Invalid
  username or password." and "Another sign-in is in progress" for the rest; (b) after five
  sequential failures the account is locked, and restarting with
  `AUTH_RECOVERY_PASSWORD` set unlocks it; (c) a `POST /login` with a body over 64 KiB is
  413; (d) logging in with `from=http:evil.example` redirects to `/queue`; (e) with no
  cookie, an HTMX POST with `HX-Current-URL` gets `HX-Redirect` back to that page; (f) with
  a session, `/watching/<id>?from=toString` is 200. POSTs need
  `Origin: http://localhost:3000`. Stop the server by PID and delete temp files. — done
  when: all match, with results noted here.

  Results (2026-12-30, dev server on a throwaway DB under `/tmp`, all matched):
  - (a) 10 parallel wrong passwords: all 401; 1 "Invalid username or password.", 9 "Another
    sign-in is in progress, try again."; one failure counted.
  - (b) Five sequential failures set `locked_until`, and the correct password was then
    refused. Restarting with `AUTH_RECOVERY_PASSWORD` cleared the lock and allowed login,
    on both the hash-changing and the already-matches path.
  - (c) A 70,024-byte body: 413.
  - (d) `from=http:evil.example`: 302 to `/queue`.
  - (e) 401 with `HX-Redirect: /login?from=%2Fwatched%3Fcategory%3D3`.
  - (f) `from=toString`, `constructor`, `__proto__`: 200 with the video's page.

- [x] 15. [user] Browser check — Claude first ensures the dev DB has more than 20 unwatched
  videos in the queue (adding marked throwaway rows via a script file if needed) and you
  start `bun run dev` in the editor's devcontainer, then log in at
  `http://localhost:3000/login` as `admin` / `dev-password-change-me`.
  (a) Double-click "Log in": you land on the queue, with no "in progress" error.
  (b) Open `http://localhost:3000/queue` and, without scrolling, stop the dev server. Click
  "Mark Watched" on a card: the error banner appears above the sidebar/menu button;
  "Dismiss" hides it.
  (c) Still stopped, scroll to the bottom: "Loading more…" becomes a **Retry** button and
  no banner appears. Click Retry: it visibly flips to "Loading more…" and back.
  (d) Start the server, click Retry: the next cards load.
  (e) Reload the queue, then log out from a second tab. Click "Mark Watched" in the first
  tab: you go to the login page without the banner, and logging in returns you to the
  queue, not a 404.
  (f) Check a narrow window too: the banner is readable and dismissable.
  — done when: you report all of these as expected. Claude then removes any throwaway rows.

  Results (2026-12-30): the user reported that all checks passed. The dev DB already had
  enough queued videos, so no throwaway rows were added.

- [ ] 16. [push] Final verification, flip spec to implemented, open the PR — run
  `bun test`, `bun run lint`, `bun check` and `bun run fallow` clean across the repo; set
  `docs/specs/039-review-hardening.md` frontmatter to `status: implemented`. Draft the PR
  (summary + test plan; note that it contains a migration, so the next release needs a
  minor version bump; that the `esbuild` advisory is accepted; and that `release.yml` is
  only exercised at the next release; end with the Claude Code attribution line). Check
  this step's box *before* pushing, commit, then ask whether the user is pushing or Claude
  should; never merge. — done when: all four commands are green, the spec is
  `implemented`, this file is fully checked, and the PR is open (or the user has been
  handed the push/PR command).
