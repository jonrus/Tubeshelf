---
status: in-progress
created: 2026-12-30
---

# Review Hardening

## Context

A full-codebase review on 2026-12-30 (run directly in conversation, not saved as its own
document) found no SQL injection, XSS, SSRF or CSRF holes. It did find a login lockout
bypass, an open redirect and several smaller robustness issues. Lockout bypass, lock
persisting through a recovery change, open redirect, the `?from=` 500 and the full-table
scan were all reproduced against an in-memory database. All findings are grouped into this
one spec: each fix is small and independent. Relates to `docs/app_idea.md` §5 "Baseline
hardening".

## Scope

**In:**

1. Parallel login attempts bypass the lockout.
2. A recovery-password restart does not clear the lockout.
3. `?from=` open redirect on https deployments.
4. A button click or form POST with an expired session records the POST URL as the return
   target, so logging back in lands on a 404.
5. No request body size limit.
6. `/watching/:id?from=toString` (also `constructor`, `__proto__`) returns a 500.
7. Feed fetch failures are silent.
8. No index on `videos.channel_id`.
9. Failed HTMX requests give no feedback; a failed scroll load sticks on "Loading more…".
10. `source-map-js` advisory in a dev dependency.
11. GitHub Actions pinned by tag, not commit.

**Out:**

- Per-IP login throttling (still deferred, as in spec 032). Behind a proxy it needs a
  decision about which forwarded headers to trust. So an outsider can still keep `admin`
  locked; item 2 only gives the owner a way back in.
- A "stale channel" badge or any other UI for broken feeds. Needs its own feature file.
- The `esbuild` advisory (moderate). It comes through `drizzle-kit`'s
  `@esbuild-kit/core-utils`, whose version range excludes the fix, and it concerns
  esbuild's dev server, which this project never runs. Accepted; no `overrides`.
- Updating the Docker base images or pinning them by digest.

## Design

### 1. One password check at a time per username

`attemptLogin` (`src/lib/auth.ts`) checks `lockedUntil` before `await`ing bcrypt, and the
success path never checks again, so every request that arrives before the fifth failure is
recorded gets its password tested.

Fix: a module-level `Set<string>` of usernames with a check in progress. After the user
lookup and the `locked` check, if the submitted username is in the set, return
`{ ok: false, reason: "busy" }`; otherwise add it, and remove it in a `finally`. Everything
from function entry to the add is synchronous (no `await` between), so two requests cannot
both pass.

- The set is keyed by the **submitted** username and applies to unknown usernames too.
  Gating only real users would make "busy" reveal which usernames exist.
- The login route shows "Another sign-in is in progress, try again." with status 401, like
  the other failures.
- With this gate no other request can change the counters during the `await`, so the
  post-verify re-read of the user row (`fresh`) is dead and is removed.
- In-memory is enough: the app is a single process.
- Accepted cost: a flood of bad attempts can also make the owner's own login report
  "busy" while it lasts.
- A double-click on "Log in" would now hit the gate and show "busy" for a correct password.
  So the login form gets `data-disable-on-submit`, and `LoginPage` loads `/js/app.js`
  (whose handlers are delegated or null-guarded) and `/js/pageshow-reload.js`, so a button
  restored from the back/forward cache is not left disabled.

Alternative rejected: counting the attempt before verifying. It changes what the stored
counter means and needs an undo on success.

### 2. Recovery restart clears the lockout

`applyRecoveryPasswordFromEnv` resets `failedLoginAttempts` to 0 and `lockedUntil` to null
whenever `AUTH_RECOVERY_PASSWORD` is set, on **both** paths: the hash-changing one, and the
"already matches" early return (which still leaves the hash and sessions alone). So
restarting with the variable set is enough to unlock. Update the recovery text in
`docs/DEPLOYMENT.md` and `.env.example` to say so.

### 3. Open redirect

`safeRedirectTarget` resolves `from` against `http://internal.invalid` and returns the raw
string. `http:evil.example` is relative against an `http:` base but absolute
(`http://evil.example/`) against the real `https:` page.

Fix: additionally require `from` to start with `/` and not with `//`, and to contain no
control characters (`/[\x00-\x1f\x7f]/`). The URL parser strips tabs and newlines, so
`/a\nb` passes the origin check and then makes the `Location` header throw (a 500, after
the session row is already created). Keep the existing
origin check (it catches `/\evil.example` and `/\t/evil.example`), and keep returning the
raw string. Do **not** return the parsed `pathname` instead: `/..//evil.example`
normalises to `//evil.example`, which would create a new open redirect.

### 4. Return target for state-changing requests

`buildLoginRedirect` records the request URL as `from`. For a POST or DELETE that is a
route with no GET handler. This affects HTMX buttons and the Watching page's plain
"Mark Watched & Return" form alike.

For GET and HEAD requests that are not from HTMX, keep using the request URL. Otherwise take
`pathname + search` from the page the user is on: `HX-Current-URL` when `HX-Request` is set,
else `Referer` (sent, because `referrerPolicy` is `same-origin`). The header's host is
ignored, and `safeRedirectTarget` still validates the value at login. If the header is
missing or unparseable, redirect to plain `/login`. An HTMX GET (the scroll loader) follows
the HTMX rule, so it returns to the list page and not to a bare fragment.

### 5. Request body limit

Add Hono's `bodyLimit` middleware in `buildApp`, after `secureHeaders`, with a 64 KiB
maximum. Every form in the app is a few short fields. Over the limit returns 413 with the
security headers. Chosen over `Bun.serve`'s `maxRequestBodySize` because `src/index.ts`
cannot be imported by tests, while the app factory can.

### 6. `?from=` prototype keys

`resolveReturnTarget` (`src/routes/queue.tsx`) uses `from in RETURN_VIEWS`, which matches
inherited keys. Use `Object.hasOwn(RETURN_VIEWS, from)`.

### 7. Log feed failures

In `src/lib/rss.ts`, every path where `fetchChannelFeed` returns null logs exactly one
`warn` with the URL: non-2xx status (include the status), network error or timeout
(include the error), and a document with no `feed` element or no title. The size-cap and
invalid-XML paths already log and stay as they are. The `if (!res.body)` return in
`readCappedBody` counts as one of these paths and needs its own warning. YouTube feeds fail intermittently, so
an occasional warning is expected; no retry, backoff or threshold is added.

### 8. Index on `videos`

Add `videos_channel_status_published_idx` on `(channel_id, status, published_at)` in
`schema.ts` and generate the migration with `bun run db:generate`.

The column order matters. `EXPLAIN QUERY PLAN` on 2026-12-30 showed that
`(channel_id, published_at)` also gets picked for the main queue query, which would then
read every video of every subscribed channel, watched ones included. With `status` second:

- the uncursored queue, the queue and category counts, and the per-channel count on
  `/channels` search on `(channel_id, status)`;
- the newest-video lookup in `applyFeedToChannel` searches on `channel_id` and sorts that
  channel's rows, instead of scanning the whole table;
- queue cursor pages, continue-watching, watched, ignored and the single-status nav counts
  keep their current plans. That is expected.

~~Re-run these plans after generating the migration.~~ Confirmed 2026-12-30: the plans match
the list above (details under step 9 of the task file). On queue cursor pages the access to
`videos` is unchanged, though the two lookups after it swapped order.

### 9. HTMX error feedback

- **Banner.** `Layout` gets a hidden banner (`role="alert"`) reading "Something went wrong.
  Reload the page and try again." with a Dismiss button. It is `fixed` to the viewport with
  a z-index above the sidebar and menu button (`z-50`), because a failed card action can
  happen far down a list. `public/js/app.js` shows it on `htmx:responseError`,
  `htmx:sendError` and `htmx:timeout`. The expired-session 401 does not trigger it: htmx
  follows `HX-Redirect` and returns before raising the error.
- **Scroll loader.** The `LoadMoreSentinel` div gets `data-load-more`, its "Loading more…"
  text goes in its own element, and it gains a hidden **Retry** button with `hx-get` (same
  URL), `hx-target="closest [data-load-more]"` (the sentinel has no id),
  `hx-swap="outerHTML"` and `hx-disabled-elt="this"`. When the failing element is the
  sentinel or inside it (`closest("[data-load-more]")`), `app.js` reveals the button, hides
  the text and does not show the banner. On `htmx:beforeRequest` inside `[data-load-more]`
  it swaps them back, so a second failure visibly changes something. A declarative button
  is used so nothing has to re-fire htmx's one-shot `revealed` trigger.
- No inline scripts or styles (CSP). Show and hide by toggling the `hidden` attribute.

### 10. Dependency advisory

`bun audit fix` moves `source-map-js` 1.2.1 → 1.2.2. Only `bun.lock` changes. `bun audit`
will still report `esbuild` (see Out).

### 11. Pin GitHub Actions

Replace each `uses: owner/action@vN` in both `release.yml` and `pr.yml` with the full
commit SHA of the current `vN` release, followed by a `# vX.Y.Z` comment. Dependabot's
`github-actions` updates maintain both. `release.yml` is the one that matters (it has
`packages: write`); `pr.yml` is pinned too so there is one convention. Job names, and so
the required checks, are unchanged. `release.yml` cannot be exercised until the next
release is published.

## Testing

- Lockout: many concurrent `attemptLogin` calls with wrong passwords plus the right one —
  only one is evaluated, the rest are `busy`; the gate is released after success, failure
  and a thrown verify; unknown usernames get `busy` too.
- Recovery: a locked account is unlocked on both recovery paths.
- Redirect: `http:evil.example`, `http:/evil.example`, `//evil.example`,
  `/\evil.example`, `/a\nb`, `/a\r\nb` all fall back to `/queue`; `/watched?category=3`
  still passes.
- Return target: HTMX requests use `HX-Current-URL`, plain POSTs use `Referer`, both give
  plain `/login` when the header is absent or garbage; an ordinary GET is unchanged.
- Body limit: oversized `POST /login` returns 413 with security headers.
- `?from=toString|constructor|__proto__` returns 200.
- Feed logging: one warn for non-2xx, network error and titleless document.
- Rendered markup contains the banner, the sentinel's Retry button and the login form's
  `data-disable-on-submit`. The show/hide
  behaviour has no JS test harness; it is checked by hand in a browser.

## Open Questions

None. The user accepted these during the review: clearing the lock on recovery is enough
for now; one generic error banner plus a Retry button on the scroll loader; a concurrent
login attempt is refused.

**Red-team (2026-12-30).** One independent pass found no blocker. Fixed: item 4 missed the
plain form POST; a CR/LF in `from` still gave a 500; the gate would have refused a
double-clicked login; the banner position, Retry feedback and sentinel markup were
unspecified; the query-plan claim was too broad; one silent `null` path in `rss.ts` was not
listed; and a wrong note about Tailwind overriding `hidden` was removed. The revised
redirect rule was then checked against real redirects, in place of a second full pass.
