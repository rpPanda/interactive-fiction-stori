# Accounts and access: security design

Status: built on main (sign-in, sessions, roles, invitations and the anonymous-to-account merge; migrations 0012 to 0018). Email verification and reset by email are not built ("Next step: email"). Where this 9 December design differs from the code, the code is right. Better Auth 1.7.x on the Kysely/pg adapter, tables `auth_user`,
`auth_session`, `auth_account`, `auth_verification`, `auth_rate_limit`. Email and password; Google wired but off; no email
is sent. Reading stays anonymous. Runs on Cloudflare Workers (Hyperdrive) and locally. Line numbers are from `e0dc516`.

Settled decisions this document hardens, not reopens: nullable `owner_id` on `world` and `work`; admin (`auth_user.role =
'admin'`) sees all; NULL-owner worlds are admin-only; a non-owner gets 404; `WORLD_EDITING` stays the global switch for the
author side; `currentReader()` is the identity seam; library sync through `reader_store`; `moveReaderKeys` at sign-in; one DAL for
authorization, proved by a source-scan test.

**Revised 9 December 2026 (standard flow).** Everyone signs up through the form; nobody is matched by email. Rights are
two columns on the `auth_user` row, `role` (`user` or `admin`) and `site_keys` (boolean), set only by script
(`npm run auth:grant -- <email> admin|site-keys`, or `--admin` / `--site-keys` on `npm run auth:user`), never by sign-up
input and never by comparing an address to an environment variable. Granting `admin` also hands the new admin every world, book and story that has no owner (stories with no `reader_id`; a story already owned by anyone is never touched). `OWNER_EMAIL` and `SITE_KEY_ALLOWLIST` no longer
exist.

**Revised 10 December 2026 (roles and invitations).** `role` is now `reader` (the default; sign-up can make nothing else), `author` or `superadmin` (what `admin` was). Everywhere this document says "user", "signed-in user" or "admin", read: an *author* may use the author side on rows they own; a *reader* may not use it at all (`reader.isAuthor` is checked first in `ownedRow` and `authorizeAuthor`, so a reader is refused every author page and action, even on a world that was once theirs); the *superadmin* is the owner and has every right the admin had. `site_keys` counts only for an author. Authors are made by an invitation the superadmin makes at `/admin` (`author_invite`: an address, a random 256-bit token of which only the SHA-256 is stored, 7 days, one use; accepted only by a signed-in account with that address, atomically under a row lock; a newer invitation for the address replaces the older; the superadmin can withdraw one) or by promotion of an existing reader there, and made readers again there; the superadmin is made only by `npm run auth:grant`. `/invite/<token>` is open to a signed-out visitor so it can say whom the link is for, never indexed and sent with no referrer; accepting is a POST, not the GET. A demoted author's worlds keep their `owner_id`; the author pages refuse them, and a build of theirs that is still running pauses at its next start.

## 1. Assets, actors, threats

| Asset | Why it matters |
|---|---|
| Site model keys and the monthly site budget (`plan/byok.md` "Spending") | Every site-key call is the owner's money. |
| Reader keys (`reader_key`, AES-GCM, AAD `reader_id + "\n" + provider`) | A leak spends someone else's provider account. |
| Uploaded manuscripts (`work`, `block`, `division` with `rights_basis <> 'public_domain_us'`) and everything derived (worlds, proposals, looks) | Private by default (PRODUCT.md "Uploaded books are private by default"). |
| Sessions (`auth_session.token`), password hashes (`auth_account.password`) | Account takeover; admin takeover is total. |
| Reader library (`reader_store`, editions incl. `storyId`) | `storyId` is a bearer capability for a live story (`app/t/[slug]/read/actions.ts:42-76`). |

| Actor | Trust |
|---|---|
| Anonymous reader (`eoo_reader` cookie or none) | Untrusted. May read ready worlds and their own stories. Nothing on the author side. |
| Signed-in user | Untrusted beyond their own rows. Author side only on worlds/works/jobs they own; model calls only on their own key unless `site_keys` or admin. |
| User with `site_keys` | As a user, plus may spend site keys on their own worlds. |
| Admin (the owner) | Everything, including NULL-owner worlds, `/looks`, `/bench`. |
| Cross-site page, crawler, link unfurler | Can make the browser send GETs and top-level navigations with Lax cookies. |
| Someone else at the same browser | Shared device: inherits whatever the browser holds. |

| # | Threat | Control (section) |
|---|---|---|
| T1 | User A reads or edits user B's world/work/job by id (IDOR) | One DAL, every entry point (3) |
| T2 | Anyone triggers paid model work on site keys | `requireSpend` on every model-calling action; no paid work on GET (3) |
| T3 | Uploaded manuscript text served to strangers | `/works` gate on work owner, dedupe scoped per owner (3) |
| T4 | A user gives themselves rights | `role` and `site_keys` not writable from input, set only by script; rights read from the row per request (2) |
| T5 | Password brute force, credential stuffing | DB-backed rate limits keyed on `cf-connecting-ip`, generic errors (2, 5) |
| T6 | CSRF on actions, open redirect on `?next=` | Origin checks, Lax cookies, path-only `next` (5) |
| T7 | Library sync abused as storage or to plant data | Key allowlist, schema, size and count caps (5) |
| T8 | Anonymous key or library moved to the wrong account | Marker, transactional move with re-encryption, idempotent (4) |
| T9 | Secrets in repo, chat, logs | Worker secrets, never echoed (6) |

## 2. Sessions

**Better Auth session cookie.** `advanced.useSecureCookies: true` in production, so the name is
`__Secure-better-auth.session_token`: `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, signed with `BETTER_AUTH_SECRET`.
- `session.expiresIn`: 30 days; `session.updateAge`: 1 day (sliding). The token rotates on every sign-in (no fixation:
  a new session row is made; the pre-sign-in cookie, if any, is never promoted).
- `session.cookieCache`: **off**. `isOwner` and `canBuildOnSiteKeys` must come from the `auth_user` row on each request
  (decision), and a cached cookie would carry a stale role for its max age. One indexed session lookup per author request
  over Hyperdrive is acceptable; reading pages do not call it unless they need the reader id.
- Sign-out is a POST and deletes the session row. Password change uses `revokeOtherSessions: true`.
- Expired `auth_session` rows: delete in the existing maintenance path (or a scheduled `delete ... where expires_at < now()`).

**Anonymous cookie `eoo_reader`.** Value `anon_` + 22 chars base64url of 16 bytes from `crypto.getRandomValues` (Web Crypto:
same code on Node and Workers). `HttpOnly`, `Secure` (production), `SameSite=Lax`, `Path=/`, `Max-Age` 400 days (the
browser cap). Not signed: it is an unguessable bearer id, and signing adds nothing an attacker without the value can use.
- Parse strictly with `/^anon_[A-Za-z0-9_-]{22}$/`; anything else is "no anonymous reader" (never an error, never a row).
- Set only with `currentReader({ create: true })` from a server action or route handler (a page render cannot set cookies).
- Better Auth user ids are alphanumeric without `_`, so `anon_` ids and user ids cannot collide in `reader_key.reader_id`,
  `model_call.key_owner` or `reader_store`. Keep it so: do not configure a custom id generator that emits `anon_`.
- `currentReader()` precedence: a valid session wins; the anonymous cookie is ignored (and cleared, section 4) once a user
  is signed in.

**Workers specifics.**
- Secrets: `BETTER_AUTH_SECRET` (`openssl rand -base64 32`, different per environment) and `BETTER_AUTH_URL`
  (`https://<production host>`) set with `npx wrangler secret put`; locally in `.env.local` (gitignored). Better Auth reads
  them from `process.env`, which the Worker fills (`cloudflare/worker.ts:27` on `build/deploy` already sets
  `DATABASE_URL` from `env.HYPERDRIVE`). Missing secret in production: fail closed (throw at first use), never fall back
  to a default.
- Database: construct the Better Auth instance lazily, after `process.env.DATABASE_URL` is set, with
  `database: { db: viewerDb(), type: "postgres" }` and `modelName` mapping to the `auth_*` tables. `createDb` on
  `build/deploy` (`src/db/index.ts`) already uses `maxUses: 1` under workerd so no connection crosses requests.
- Rate limits: `rateLimit: { enabled: true, storage: "database", modelName: "auth_rate_limit" }`. Memory storage is per
  isolate on Workers and would not limit anything. `enabled: true` explicitly: it is off by default outside production,
  and the negative tests need it on.
- **`auth.api.*` calls from server code are not rate limited** (Better Auth docs, "Rate Limit"). Sign-in and sign-up must
  go through the HTTP handler (`app/api/auth/[...all]/route.ts`, client `authClient.signIn.email`), not a server action
  that calls `auth.api.signInEmail`. If a server action is ever used, it must call our own limiter first.
- Client IP: `advanced.ipAddress.ipAddressHeaders: ["cf-connecting-ip"]`. Cloudflare sets it and overwrites a client
  value, and the Worker is reachable only through Cloudflare (`workers_dev` URL included). Do not list
  `x-forwarded-for`. Locally Better Auth uses `127.0.0.1`. IPv6 is counted per /64 (default; keep).
- `trustedOrigins: [BETTER_AUTH_URL]`, plus `http://localhost:3000` only when `NODE_ENV !== "production"`. No wildcards.

**Passwords.** Better Auth's default hash is scrypt (pure JS, `@noble/hashes`). Keep scrypt and its parameters; do not
lower them to save CPU. Risk: each hash costs tens of ms or more of Worker CPU (not measured here); `build/deploy`'s
`wrangler.jsonc` sets `limits.cpu_ms: 120000`, so it will not time out, but every sign-in/sign-up attempt is billable CPU
and a cheap DoS amplifier. The control is the rate limit above. Measure p50 on Workers before launch; if it is too slow,
a custom `password.hash/verify` on `node:crypto` scrypt (nodejs_compat, native) with the same parameters and output
format is the fallback, never a weaker algorithm. Policy: `minPasswordLength: 10`, `maxPasswordLength: 128` (bounds hash
input), no composition rules, no expiry. Script-made admin and site-key accounts get generated passwords of 24+ chars.
Passwords are hashed with salted scrypt (node:crypto on Node, pure JS on Workers) and never stored reversibly.

**What users can write about themselves.** `role` and `siteKeys` (column `site_keys`) are `additionalFields` with
`input: false`, so sign-up and `updateUser` cannot set them; only `npm run auth:user` and `npm run auth:grant` write them.
Rights come from the `auth_user` row behind the session on every request, so a grant or revoke applies at once. A user may
sign up with any address, including one that looks like the owner's: it grants nothing. `deleteUser` off until the owner
decides (section 8).

**Spend cap per user.** Everyone except admins has a daily cap on site-key spend, `SITE_USER_DAILY_USD` (default 0.50,
per user per UTC day). The budget code and the counter belong to the BYOK work (`plan/byok.md`), not to accounts.

**Site switches** (`src/auth/site.ts`, read per request): `SITE_SIGNIN_REQUIRED=on` makes every page except the sign-in
pages and the auth API need a signed-in user (off by default; production sets it on in `wrangler.jsonc`). The signed-out exceptions are the front page, a title's back cover and its prepared first chapter, for GET and HEAD only (`PUBLIC_READ` in `proxy.ts`, committed in `84c4d29`, `0fca7e4` and `368c7d5`); see [ARCHITECTURE](ARCHITECTURE.md), "Follow-up, 11 December 2026". `proxy.ts` checks only the session cookie's signature
(`src/auth/cookie-gate.ts`, Web Crypto, no database: the proxy may import nothing that touches pg or Better Auth, or the
Cloudflare build fails every request). A session revoked on the server, e.g. by a password change elsewhere, still passes
that gate until its cookie expires; every author page, server action and account page does the full database session
check. `SIGNUP=off` closes web sign-up (accounts are then made with
`npm run auth:user`).

## 3. Authorization

One module, e.g. `src/auth/access.ts`, is the only place that turns an id from a request into a permitted row. Pages call
it and `notFound()` on refusal; actions call it and return their usual error words. Layouts and `proxy.ts` never authorize:
`proxy.ts` may only redirect a request without a validly signed session cookie to `/sign-in?next=...` (optimistic: signature
only, no database lookup).

```
requireAuthor()                      editingEnabled() else 404; currentReader() is kind 'user' else 404
requireWorld(worldId, need)          requireAuthor; UUID; world row; reader.isOwner || world.owner_id === reader.id else 404
requireWork(workId, need)            same on work.owner_id
requireJob(jobId, need)              same on (select work.owner_id from build_job join work) - never build_job.world_id
need = "view" | "edit" | "spend"     "spend" adds: reader.canBuildOnSiteKeys || await hasReaderKey(reader.id), else
                                     "Add your own key in Settings to do this."
```
- NULL `owner_id` matches nobody but admin (`=` against NULL is false; write the comparison in JS on the loaded row, not
  `where owner_id = $reader` with an admin bypass in SQL that could be dropped).
- Refusal is the same 404 / "We can't find this world." whether the row is missing or someone else's.
- `canBuildOnSiteKeys` = `role === 'admin'` or `auth_user.site_keys`, read from the DB row behind the session on every
  request (`readerFlags` in `src/identity/reader.ts`), never from a form, cookie or email.
- Second-level ids (proposalId, entityId, runId, itemId, a/b) stay scoped by `world_id` in their queries, as today
  (e.g. `src/builder/extract/answer.ts:41`, `:71`). Keep that; the DAL authorizes the world, the query binds the child.
- A spend check passes the payer to the work: the job/run records `key_owner` (null = site key) from the reader at start;
  the runner never re-derives it from a later request.

### Matrix (every entry under `app/` touching worlds, works, jobs, looks)

Key: **A** = `requireAuthor`; **W/K/J(view|edit|spend)** = `requireWorld/Work/Job`; **Adm** = admin only; **Pub** = no account.
"Today" is the current gate; **HOLE** marks what is open today once accounts exist.

| Entry (file:line) | Id taken | Today | Required |
|---|---|---|---|
| `app/worlds/page.tsx:53` list | none | `listWorlds` (all; with editing on `worldVisible` is true for all, `src/viewer/queries.ts:28-29`), `listBuilds` (all, `src/viewer/author.ts:140`) | A; both queries filtered `owner_id = reader.id` unless admin. **HOLE**: lists every author's worlds and books. |
| `app/worlds/new/page.tsx:30` | none | editing | A (proxy also redirects to sign-in) |
| `app/worlds/new/[workId]/page.tsx:46-53` | workId | editing + UUID | K(view). **HOLE**: shows any work's chapters, report, estimate. `jobForWork` redirect only after K. |
| `app/worlds/reading/[jobId]/page.tsx:65-71` | jobId | editing + UUID; **calls `resumeIfIdle` on GET (:70)** | J(view) before anything; then resume only if J(spend) passes for the job's recorded payer (key still present, or payer has `site_keys` or is admin). **HOLE**: any GET (prefetch, unfurler, cross-site link) restarts paid work on any job. |
| `app/worlds/[worldId]/page.tsx:59` | worldId | `getWorld` | W(view) |
| `.../workings/page.tsx:44` | worldId | `getWorld` only, no editing check | W(view) **HOLE** (admin-oriented page; owner decides whether authors see it, default W(view)) |
| `.../quality/page.tsx:39` | worldId | `getWorld` only, no editing check; shows cost | W(view) **HOLE** |
| `.../quality/sample/page.tsx:40` | worldId | `getWorld` only | W(view); its verdict form posts to `edit` (below) |
| `.../ready/page.tsx:53`, `profile:180`, `review:59`, `people:37`, `people/[entityId]:44`, `places:40`, `places/[entityId]:46`, `history:49`, `report:70`, `timeline:46`, `material:44`, `story:69`, `entities/[entityId]:51`, `proposals:47`, `questions:50`, `pairs/[a]/[b]:53` | worldId (+ entity/pair ids) | `getWorld` = `worldVisible`: with editing on, **every** world | W(view). **HOLE** with editing on (all worlds visible to all). |
| `.../map/page.tsx:57` | worldId | `getWorldMap` → `worldVisible` (`src/viewer/map.ts:182`) | W(view) **HOLE** as above |
| `app/worlds/actions.ts:329` `edit` (all intents incl. accept/reject/reopen/look.set/sample verdicts) | worldId, proposalId, entityId | `assertEditing` (:338) | W(edit). `back` redirect already pinned to `/worlds/${worldId}/` (:349); keep. |
| `actions.ts:540` `ask` | worldId, entityId | `assertEditing` | W(spend) — model call (`proposeEdits` in `after`) |
| `actions.ts:591` `answer`, `:599` `keepAsRead`, `:608` `takeBack` | worldId, proposalId(s), undo token | `assertEditing` (:579) | W(edit). Undo token's proposal ids stay world-scoped. |
| `actions.ts:622` `notQuite` | worldId, entityId | `assertEditing` | W(spend) |
| `app/worlds/book-actions.ts:32` `suggest` | none (file) | editing | A; no storage, no spend. Size check before read (:25) stays. |
| `book-actions.ts:46` `bringIn` | none → new work | editing | A; insert `work.owner_id = reader.id`. **HOLE**: dedupe by `file_sha256` is global (`src/corpus/upload.ts:139-141`) and returns another author's title and `/worlds/new/<their workId>`; scope the lookup to `owner_id = reader.id` (unique index `(owner_id, file_sha256)`, not global). Same for slug collision probe (:161), harmless once `/works` is gated. |
| `book-actions.ts:68` `startReading` | workId | editing | K(spend); record payer on the job. **HOLE**: any workId → paid build on site keys. |
| `book-actions.ts:95` `answerBuild` (stop / try-again / carry-on) | jobId | editing | stop: J(edit); try-again and carry-on: J(spend). **HOLE**: stop or raise the cap of anyone's build. |
| `app/worlds/ready-actions.ts:31` `chooseRating`, `:50` `takeOffShelf` | worldId | editing | W(edit) |
| `ready-actions.ts:39` `markWorldReady` | worldId | editing | W(spend) (its `refillPool` is paid). See owner decision 8.3 on who pays for strangers' stories afterwards. |
| `app/looks/[world]/page.tsx`, `preview/page.tsx`, `actions.ts` `saveKitAction`, `draftKitsAction`, `redrawPicturesAction` | a built world's id (a catalogue key, `holmes` or `austen`, stands for the world built from its book) | editing | W(edit) for the page, the preview and the save (`resolveWorld`: the world's author or the superadmin; a catalogue key is the superadmin's alone); W(spend) for the draft and the redraw (a key that may pay; the redraw only counts until it is confirmed). The kit editor is open to the world's author, as G11 asks; the old `draftLooksAction` and its server files are gone. |
| `app/works/[slug]/[division]/page.tsx:47` | slug, `?world=`, `?entity=` | `sourceServable(rights, editingEnabled())` (`src/viewer/author.ts:151`) | Pub if `public_domain_us`; else K(view) on the division's work. `?world=` goes through a non-throwing `canViewWorld` (null when not permitted) instead of `getWorld` (:53). **HOLE**: with editing on, any manuscript is served to anyone who guesses the slug (slug = slugified title). |
| `app/bench/page.tsx:36`, `actions.ts:9` `revealRun` | runId | none | Adm (reads `eval/prose-bench/runs`). **HOLE** today, low value. |
| `app/plates/[world]/[place]/route.ts:14` | world id, place | file exists + rating set | Pub, with no owner check: the Next image optimizer fetches plates with no cookies. A picture is served only if it exists and a rating is set, so a not-yet-ready world's pictures are public to anyone holding the world UUID (accepted residual). |
| `app/w/actions.ts:22` `askForAnother`, `:34` `askedStatus` | world slug/id, askKey | ready worlds only (`worldBySlug` → `readySlugged`) | Pub (reading side). Unchanged. |
| `app/t/[slug]/read/actions.ts:25-76` | storyId (bearer) | UUID check | Pub, unchanged. Never log storyIds; `reader_store` holds them only under the owning user. |
| `app/api/auth/[...all]/route.ts` (new) | — | — | Better Auth handler: rate limited, Origin-checked. |
| Library sync actions (new, section 5) | none from client | — | Signed-in user; user id from session only. |
| `build/deploy` `app/internal/work/route.ts` | job/story ids | `x-work-secret` | Unchanged; resolves payer from the row, never from the message. |

Other places that make worlds/works must set the owner: `src/builder/job/stages.ts:214-221` (`createWorldFor`) copies
`work.owner_id` into `world.owner_id` in the same transaction — the job has no `world_id` until this stage runs, so
before it only the work can authorize the job. `scripts/survey.ts:27`, `scripts/copy-world.ts:17` leave NULL (admin-only).

**Source-scan test** (extend `tests/author-pages.test.ts:152-160`): every `page.tsx` under `app/worlds/`, `app/looks/`,
`app/bench/`, `app/works/`, and every exported function in a `"use server"` file under those dirs, references one of
`requireAuthor|requireWorld|requireWork|requireJob|requireAdmin`; and no file under `app/` imports `getWorld`,
`worldVisible`, `listWorlds` or `listBuilds` except through the DAL. A scan proves presence, not order: the behavioural
tests in section 7 prove the check runs before the work.

`worldVisible`'s public-domain rule (`src/viewer/queries.ts:19-32`) and its test ("a world built from an uploaded
manuscript, with editing off", `tests/author-pages.test.ts`) conflict with "non-owner gets 404": see 8.1.

## 4. Anonymous → account

Two independent movers, both idempotent.

**A. Server rows (`moveReaderKeys(trx, anonId, userId)`).** Runs in a Better Auth `hooks.after` on `/sign-in/email`,
`/sign-up/email` and `/callback/:id`, only when `ctx.context.newSession` exists and the request carries a valid
`eoo_reader`.
1. `begin`; `select ... from reader_key where reader_id = anonId for update` (and the user's rows `for update`).
2. For each anon key: if the user has no key for that provider, decrypt with AAD `anonId\nprovider` and re-encrypt with
   AAD `userId\nprovider`, fresh IV, insert for the user. A plain `update reader_id` would make every moved key
   undecryptable (`plan/byok.md` "Storage"). If the user already has one for that provider, the account's key wins.
   Delete the anon row either way. A key that fails to decrypt (changed master key) is deleted, not moved.
3. `update model_call set key_owner = userId where key_owner = anonId`; same for any story/build `key_owner` columns.
4. `commit`. Then clear `eoo_reader` (`Max-Age=0`) on the same response.

Failure: if the transaction fails, sign-in still succeeds, the cookie is **not** cleared, and the error is logged without
key material. `currentReader()` ignores the anonymous cookie while signed in, so nothing is spent under it; the next
sign-in, or a `claimAnonymous()` server action the client calls once after sign-in, retries. Replay: a second run finds
no anon rows and is a no-op; two concurrent sign-ins serialize on the row locks. The anon id is only ever read from the
HttpOnly cookie, never from a parameter.

**B. Browser library (`reader_store`).** Client-side, after a session is known (`eoo:owner` = marker key):
1. `marker === userId`: push local synced keys, pull, done.
2. `marker` set and `!== userId`: the browser holds another account's leftovers. Delete all synced keys locally (no push),
   pull, set marker.
3. No marker (anonymous library): push all synced keys, pull, set marker **after** both succeed.
4. Pull writes through `write()` (`lib/edition.ts:79`) so the `eoo:change` listeners update.
Merge (server, one transaction per push, `insert ... on conflict (user_id, key) do update ... where`):
`eoo:edition:*` and `eoo:place:*` (where the reader last was in an edition: `{storyId, at, readAt}`) newer `readAt` wins (ties: keep server); `eoo:next-number` = `greatest`; `eoo:current`,
`eoo:whole-chapter` last write wins. Server clamps incoming `readAt` to `now() + 5 min` so a forged future time cannot pin
an edition. Deletion: `removeEdition` (`lib/edition.ts:121`) also calls `forgetLibraryKey(key)`; without it a removed book
returns from another device.
Failure: a failed push or pull leaves localStorage untouched and the marker unset (case 3) or unchanged; the next load
retries; the merge rules make a repeated push harmless.
Sign-out: client deletes synced keys and `eoo:owner`, then POSTs sign-out. If the script never runs, case 2 catches it.

**Shared device.** Whoever signs in first on a browser with an anonymous library or anonymous key takes both (case 3 and
mover A). That is the decided behaviour; the copy at sign-in should say so ("Books and the key saved in this browser will
move to your account"). See 8.4.

## 5. Request-level controls

**CSRF / Origin.** Server actions are POSTs; Next.js rejects an action whose `Origin` does not match the host. Do not set
`experimental.serverActions.allowedOrigins`. Better Auth checks `Origin` against `trustedOrigins` on its POST endpoints.
`SameSite=Lax` keeps both cookies off cross-site POSTs. GETs must have no side effects: the one today is
`resumeIfIdle` on the reading page (section 3). Sign-out is POST only.

**`?next=` and `callbackURL`.** One `safeNext(raw)`: string ≤ 512 chars; starts with `/`; not `//` or `/\`; no control
characters or backslash; `new URL(raw, BETTER_AUTH_URL).origin === new URL(BETTER_AUTH_URL).origin`; return
`pathname + search + hash`, else `/`. Use it for sign-in, sign-up and Google `callbackURL`. Better Auth also validates `callbackURL` against `trustedOrigins`; keep that list exact.

**Enumeration (no email sending).** Sign-in: one message, "That email and password don't match", for unknown email and
wrong password (Better Auth default; verify it also hashes on unknown email so timing matches). Sign-up: Better Auth
answers "user already exists" for a taken email; without email verification there is no inbox-based way to hide that,
and it is acceptable here (beta, low-value accounts) given the sign-up rate limit. No address is reserved, so there is no
list to probe. `databaseHooks.user.create.before` covers every creation path, Google included, for the `SIGNUP=off` check.

**Brute force.** `customRules`: `/sign-in/email` 5 per 60 s per IP; `/sign-up/email` 3 per 10 min per IP;
`/sign-in/social` 10 per 60 s; default 100 per 60 s. No per-account lockout (it lets anyone lock the owner out); the
owner's generated password makes online guessing hopeless. A distributed stuffing attack on user accounts is accepted
for the beta; add a per-email failure counter later if it shows up in `auth_rate_limit`.

**Library sync limits** (validated once, server-side, zod):
- Keys: exactly `eoo:current`, `eoo:next-number`, `eoo:whole-chapter`, `^eoo:place:[A-Za-z0-9._#-]{1,160}$`, or `^eoo:edition:(?!ask:)[A-Za-z0-9._#-]{1,160}$`.
  Anything else rejected (not silently dropped, so client bugs show).
- Values: edition = JSON object matching an `Edition` schema built from `lib/edition.ts:15-43` (each string ≤ 2 KB,
  `made` ≤ 200 entries, `storyId`/`beginKey` UUID, numbers finite); counter = integer 0..1,000,000; current = a key-safe
  slug ≤ 160; whole-chapter = the literal values the client writes. Each value ≤ 16 KB serialized.
- Per call ≤ 500 entries and ≤ 1 MB body (Next's server action default limit; do not raise it). Per user ≤ 2,000 keys and
  ≤ 5 MB total, checked inside the transaction; over the cap → refuse the push with a message, keep local data.
- `user_id` comes from the session; no parameter names a user.

## 6. Secrets and Google OAuth

- Never in the repo, prompts, chat, logs, errors or the client bundle. Production: `npx wrangler secret put NAME`.
  Local: `.env.local`. An agent that needs one uses the secret card, never asks in chat.
- Names: `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `SITE_SIGNIN_REQUIRED`, `SIGNUP`, `SITE_USER_DAILY_USD`,
  `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `AUTH_GOOGLE` (`on` to enable). `KEY_ENCRYPTION_KEY` is BYOK's and separate.
- Rotating `BETTER_AUTH_SECRET` signs everyone out; do it on suspicion of a leak. DB read access equals session
  theft (session tokens are stored server-side): keep Hyperdrive/Neon credentials as secrets only.
- Do not log request headers, cookies, `auth_*` rows or `reader_store` values. Workers observability is on
  (`wrangler.jsonc`); log ids and outcomes only.

**Google (owner's steps, when turning it on).**
1. console.cloud.google.com → create or pick a project.
2. APIs & Services → OAuth consent screen: External; app name, support email; scopes `openid`, `email`, `profile` only;
   while in Testing, add the beta testers as test users.
3. APIs & Services → Credentials → Create credentials → OAuth client ID → Web application.
   Authorized JavaScript origins: `https://<production host>`, `http://localhost:3000`.
   Authorized redirect URIs: `https://<production host>/api/auth/callback/google`,
   `http://localhost:3000/api/auth/callback/google`.
4. Copy client id and secret straight into `npx wrangler secret put GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`
   (and `.env.local` for local). Set `AUTH_GOOGLE=on`.
5. The provider is registered only when all three are present. Account linking: allow implicit linking for `google` only
   when Google reports `email_verified`; verify Better Auth 1.7's behaviour with a test (7.16) before enabling.

## 7. Negative tests the implementers must write

Each runs against the test database (`tests/test-db.ts`) with `WORLD_EDITING=on` unless stated; A and B are users,
Adm is admin; "404" means `notFound()` for pages and the not-found error words for actions.

1. Setup A owns world W. Action: B calls every page in section 3 for W (table-driven). Expect 404, same as a random UUID.
2. Setup W owner NULL. Action: A loads `/worlds/W` and calls `edit`. Expect 404 / refusal; Adm succeeds.
3. Setup none signed in. Action: each author action with a valid W. Expect refusal, no row written, no `after` scheduled.
4. Setup A owns W, `WORLD_EDITING` unset. Action: A loads `/worlds/W`, calls `edit`. Expect 404 / "Editing is switched off".
5. Setup A owns work K (job J queued, no world yet). Action: B loads `/worlds/reading/J`. Expect 404 and `resumeIfIdle`
   not called (spy) and no lease taken.
6. Setup A owns J; A without `site_keys`, no reader key. Action: A loads `/worlds/reading/J`. Expect page renders, job not
   resumed, "add your key" shown.
7. Setup A without `site_keys`, no key, owns K. Action: `startReading(K)`, `ask`, `notQuite`, `markWorldReady`,
   `answerBuild(carry-on|try-again)`. Expect each refused with the key message; no `build_job`/`builder_run` row, no
   `model_call`.
8. Setup B owns K. Action: A `startReading(workId=K)`, `answerBuild(jobId=B's job, stop)`. Expect not found; B's job unchanged.
9. Setup A owns W1, B owns W2 with proposal P. Action: A `answer({worldId: W1, proposalId: P})`, `edit` with W1 and P.
   Expect refusal; P unchanged.
10. Setup B uploaded file F. Action: A `bringIn(F)`. Expect A gets a new work (or A's own duplicate message), response
    contains neither B's title nor B's work id.
11. Setup B's non-public-domain work with slug S. Action: anonymous and A GET `/works/S/<division>`. Expect 404; B and Adm 200;
    a `public_domain_us` work 200 for anonymous.
12. Setup B owns W. Action: A GET `/works/<public slug>/<div>?world=W&entity=E`. Expect page renders without W's name or links.
13. Action: web sign-up with any address, including one that looks like the owner's, with `role: "admin"` and
    `siteKeys: true` in the body. Expect role `user`, `site_keys` false, `canBuildOnSiteKeys` false (`tests/auth-accounts.test.ts`).
14. Action: signed-in A calls `updateUser({ role: "admin", siteKeys: true })`. Expect both ignored; rights unchanged.
15. Setup A has `site_keys`; then a script clears it. Action: `startReading`. Expect refusal (read per request).
16. Setup Google mocked; Google email = the address of an existing password account, with `email_verified: false`. Expect
    no account created and no link to the existing user.
17. Action: 6 sign-in attempts from one `cf-connecting-ip` in 60 s. Expect 6th is 429; a differing `x-forwarded-for` does
    not reset it; counter row in `auth_rate_limit` (proves DB storage).
18. Action: sign-in with unknown email vs wrong password. Expect same status and body.
19. Action: sign-in with `next` = `//evil.com`, `/\evil.com`, `https://evil.com`, `/%0d%0aLocation:x`, `javascript:x`.
    Expect redirect to `/`. `/worlds/W?x=1#y` preserved.
20. Action: POST a server action and the Better Auth sign-out with `Origin: https://evil.example`. Expect rejected.
21. Setup anon cookie X with an OpenAI key and `model_call` rows. Action: sign up as A. Expect key decrypts under A,
    no row for X, `key_owner` moved, `eoo_reader` cleared. Run the mover again: no change.
22. Setup as 21 but A already has an OpenAI key. Expect A's key kept, X's deleted.
23. Setup mover forced to throw. Expect sign-in succeeds, cookie kept, A has no X rows half-moved (transaction rolled back).
24. Action: sync push with keys `eoo:edition:ask:k`, `eoo:look-draft:x`, `__proto__`, 501 entries, a 17 KB value, an
    edition with `readAt` year 3000, and as anonymous. Expect each refused (the future `readAt` clamped, not trusted);
    nothing written for the anonymous call.
25. Setup A at the 2,000-key cap. Action: push one more. Expect refusal, existing rows unchanged.
26. Setup localStorage marker = A, A's editions present. Action: B signs in on that browser. Expect A's editions removed
    locally, not present in B's `reader_store`.
27. Action: anonymous `/looks/<world>`, A `draftLooksAction`, A `/bench`, A `revealRun`. Expect 404 / refusal; Adm allowed.
28. Setup A's world W not ready, rating chosen, plate exists. Action: anonymous GET `/plates/W/<place>`. Expect 404.
29. Source scan (section 3) fails when a new `page.tsx` under `app/worlds/[worldId]/` omits the DAL call.

## Next step: email

No email is sent yet, so there is no address verification and no "forgot password" link. Email comes next: verification
(a link proves the address is the user's, so `email_verified` means something and Google accounts can link safely) and
password reset by link (users reset their own password; it ends their other sessions). Until then, when a reader forgets
their password the owner runs `AUTH_PASSWORD=... npm run auth:password -- --email a@b.com` (without `AUTH_PASSWORD` it asks
at a hidden prompt, never argv), which sets the password and ends that account's sessions.

See [O3's integration checklist](#password-reset-by-email-integration-checklist-o3) below; no mail provider or email-reset flow is configured.

## 8. For the owner to decide

1. Today, with editing off, a world built only from public-domain books is visible read-only to everyone
   (`src/viewer/queries.ts:19-32`, tested in `tests/author-pages.test.ts`). The decisions (editing gates the author side;
   non-owner 404) end that. This design follows the decisions; say if public-domain builder pages should stay public.
2. Production `wrangler.jsonc` has `WORLD_EDITING: "off"`. Authors can build in production only once it is `on`, which
   is safe only after every HOLE in section 3 is closed.
3. Once a user's world is marked ready, strangers' stories in it are planned and written on site keys
   (`refillPool`, `askForAnother`, `beginLiveStory`). Decide whether only admin may mark ready, or whose key pays.
4. Shared device: the anonymous key and library move automatically to whoever signs in first. A confirm step would avoid
   it, at the cost of one more screen.
5. Account deletion: off. If turned on, choose whether the user's works and worlds are deleted (private manuscripts) or
   become NULL-owner (admin-only).
6. Whether authors see `/workings` and `/quality` at all (they describe themselves as the builder's own pages).

## Password reset by email: integration checklist (O3)

**Status: checklist only.** No email-reset application code, provider, sender domain, test inbox or delivery policy is in place. Do not start implementation until the operator has supplied and approved the prerequisites below. This card does not choose a vendor or add a token service.

### Operator prerequisites

- [ ] Choose a Worker-compatible mail transport: HTTPS API or a Workers-compatible SMTP relay. Check idempotency-key support, delivery/bounce status, EU/UK data handling and retention, sub-processors and transfers, cost per message, and bounded timeout behaviour. Agree how to handle an ambiguous send without duplicating it.
- [ ] Verify a sender domain. Follow the chosen transport's generic DNS steps for SPF and DKIM, publish a DMARC policy, and check alignment between the visible From domain and authenticated sender. Confirm DNS and a test message before enabling the form.
- [ ] Confirm the trusted app origin in the target environment. `src/auth/server.ts` takes `BETTER_AUTH_URL` as the base URL and trusts it plus the comma-separated `BETTER_AUTH_TRUSTED_ORIGINS`; `wrangler.jsonc` currently declares `https://ifstori.website` as `BETTER_AUTH_URL`. Verify the staging origin, the deployed value and exact origin allowlist; keep local origins out of production.
- [ ] Supply a test inbox controlled by the operator.
- [ ] Approve the delivery policy: per-IP request and token-attempt limits, finite retry count and timeout, the token expiry window, delivery-status handling, and the exact email content. The form and its response must not disclose whether an account exists. The email may say a reset was requested, give the reset link and explain what to do if it was not requested; it must not include role or story details, marketing or tracking pixels. Disable provider click tracking and link rewriting; verify neither they nor Worker invocation logs retain or expose reset URLs (`wrangler.jsonc:20` enables observability).

### Installed Better Auth facts

The installed version is **1.7.30** (`node_modules/better-auth/package.json:3`).

- `emailAndPassword.sendResetPassword` is the native email callback; without it, `POST /api/auth/request-password-reset` returns `RESET_PASSWORD_DISABLED`. The callback receives the user, URL and token. `resetPasswordTokenExpiresIn` defaults to 3,600 seconds (one hour); `onPasswordReset` is available after a successful reset. (`node_modules/@better-auth/core/dist/types/init-options.d.mts:728-760`; `node_modules/better-auth/dist/api/routes/password.mjs:20-57, 73-97, 170`)
- The native request endpoint is `POST /api/auth/request-password-reset`, with an optional `redirectTo`. The callback link uses `GET /api/auth/reset-password/:token`; it checks the token and expiry, then redirects to the callback destination (`callbackURL`, supplied through `redirectTo`) with the token in the query, or `error=INVALID_TOKEN`. This GET does **not** consume the token. `POST /api/auth/reset-password` accepts the token and new password; it atomically consumes the verification value during the password change, so a second POST cannot reuse it. (`node_modules/better-auth/dist/api/routes/password.mjs:20-34, 86-97, 98-171`; `node_modules/better-auth/dist/db/internal-adapter.mjs:862-875, 908-952`)
- `revokeSessionsOnPasswordReset` defaults to `false`. When enabled, Better Auth deletes all database sessions as part of the password-reset transaction when the adapter supports transactions; secondary-storage session removal is best-effort. The current auth database is configured with transactions. Set this option explicitly for O3. (`node_modules/@better-auth/core/dist/types/init-options.d.mts:783-790`; `node_modules/better-auth/dist/utils/password.mjs:16-45`; `src/auth/server.ts:37-39`)
- Once `sendResetPassword` is configured, known and unknown addresses both return HTTP 200 with Better Auth's same default text: “If this email exists in our system, check your email for the reset link” (the installed string has no final period). For an unknown address it generates a dummy id and performs a verification lookup as a timing mitigation; this is not a constant-time guarantee.
  A known address creates a token and calls `sendResetPassword` before its returned promise is passed to `runInBackgroundOrAwait`; a Better Auth background-task handler therefore cannot defer starting delivery. With no handler the promise is awaited; with one, the already-started promise is handed to the handler (`node_modules/better-auth/dist/api/routes/password.mjs:73-96`; `node_modules/better-auth/dist/context/create-context.mjs:216-226`; `src/auth/server.ts:88-92`). Schedule the provider call itself as a function inside `sendResetPassword` using the existing `next/server` `after()` pattern (`app/t/[slug]/read/actions.ts:5,24-29`; `node_modules/next/dist/docs/app/api-reference/functions/after.md:6-10`). This is best-effort work, not a durable delivery queue; keep its deadline bounded because this app's Worker `after()` work is limited to 30 seconds (`src/work/index.ts:1-6`). Catch and sanitize provider failures inside the deferred function. Exact response-time equality is **UNVERIFIED**.
- The POST request endpoint accepts `redirectTo`, and its router-wide origin check also reads `callbackURL`, `errorCallbackURL` and `newUserCallbackURL` from the body/query before endpoint validation. It logs rejected values. The preview GET skips that global check but its endpoint check validates `callbackURL` and logs rejected URLs. For POST, the origin check also falls back to `Referer` and logs it raw when rejected (`node_modules/better-auth/dist/api/index.mjs:154-165`; `node_modules/better-auth/dist/api/routes/password.mjs:20-34, 49-50, 98-103`; `node_modules/better-auth/dist/api/middlewares/origin-check.mjs:43-69, 71-89, 96-117`).
  The installed `logger.log(level, message, ...args)` option can sanitize or suppress those Better Auth log messages (`node_modules/@better-auth/core/dist/env/logger.d.mts:34-44`; `node_modules/@better-auth/core/dist/types/init-options.d.mts:1277`; `node_modules/@better-auth/core/dist/env/logger.mjs:56-70`; `node_modules/better-auth/dist/context/create-context.mjs:58`). `onAPIError.onError` alone is too late for logs already emitted by the middleware (`node_modules/better-auth/dist/api/index.mjs:198-222`). Whether this covers every OpenNext/Worker invocation or access-log sink is **UNVERIFIED**.
- The database rate limiter is enabled with `storage: "database"` and `modelName: "auth_rate_limit"`. It keys by IP plus the concrete normalized pathname; normalization strips the base path and trailing slash only. An exact `/reset-password` rule covers only the POST. A wildcard custom rule matches preview GET paths but does not normalize the key, so `/reset-password/*` alone still stores the raw token-bearing path.
  Disable Better Auth's limiter for that GET pattern with a `false` custom rule, then enforce an atomic, database-backed preview limit at `app/api/auth/[...all]/route.ts` before Better Auth sees the request, keyed by the trusted client IP (`BETTER_AUTH_IP_HEADER=cf-connecting-ip`) and a constant preview-bucket label—not by URL or token. Reject at the boundary if that trusted IP is missing; Better Auth's own fallback is shared per concrete path, not globally (`node_modules/better-auth/dist/api/rate-limiter/index.mjs:243-279`). Keep this fixed-label bucket in `auth_rate_limit` with a 60-second window, below Better Auth's current 600-second pruning horizon (the existing `/sign-up/email` rule); the limiter prunes the whole table using its longest configured window. Recheck if configured windows change (`node_modules/better-auth/dist/api/rate-limiter/index.mjs:82, 174-195`; `src/auth/server.ts:84-86`). The table has a unique key and counter for the bucket (`db/migrations/0012_auth.sql:63-69`). Keep Better Auth's database limits for both POST endpoints. A custom rule replaces the applicable default: preserve `/request-password-reset` at 3 per 60 seconds unless the operator explicitly approves relaxing it; set the POST reset-attempt limit to the approved policy. (`src/auth/server.ts:79-92`; `wrangler.jsonc:44-45`; `node_modules/better-auth/dist/api/rate-limiter/index.mjs:243-279, 305-318`)

### Planned changes (not made)

- In `src/auth/server.ts`, configure Better Auth's native reset callback through the operator-approved transport, the approved expiry and `revokeSessionsOnPasswordReset: true`. Inside `sendResetPassword`, schedule `after(() => deliverResetEmail(...))` and return without awaiting the provider; leave Better Auth's global `advanced.backgroundTasks.handler` unchanged because it receives an already-started promise (`node_modules/better-auth/dist/api/routes/password.mjs:88-92`; `node_modules/better-auth/dist/context/create-context.mjs:216-224`). This `after()` delivery is best-effort; keep its deadline within the Worker limit (`app/t/[slug]/read/actions.ts:24-29`; `src/work/index.ts:1-6`). Keep the existing password bounds, trusted origins, secure-cookie behaviour and database rate-limit storage.
- In `app/sign-in/page.tsx`, pass a non-secret reset-availability value to the existing form. In `app/sign-in/form.tsx`, show **Forgot password?** linking to `/sign-in/forgot-password` only when reset delivery is configured; retain the owner-help copy otherwise.
- Add `app/sign-in/forgot-password/page.tsx` and `app/sign-in/reset-password/page.tsx` (both new). The first requests a reset; the second accepts a new password and confirmation, shows pending and mismatch states, gives expired/invalid links a fresh-request link, and sends success to sign-in. Use `/sign-in/reset-password` as the fixed `redirectTo`. Do not submit on page load: a link preview GET must not consume the token. Keep the token page free of third-party resources and prevent its URL from reaching analytics or referrers.
- Add `src/auth/mail.ts` (new) as the server-side transport boundary. Pass only the trusted-origin link to the provider. Do not log or send to analytics any address, URL or token; redact access logs for reset URLs. Disable provider click tracking/link rewriting and verify Worker invocation logs do not retain or expose reset URLs (`wrangler.jsonc:20`). Catch timeouts and provider failures without exposing account existence or passing raw provider errors to Better Auth's logger.
- Keep requests on the existing Better Auth HTTP handler, `app/api/auth/[...all]/route.ts`. Whitelist only the native fields: request-reset POST body `{ email, redirectTo: fixed route }` with no query fields; reset POST body `{ newPassword, token? }` and query `{ token? }`; preview GET token path and query `{ callbackURL: fixed route }`. Discard all other body/query keys, including `callbackURL`, `redirectTo`, `errorCallbackURL` and `newUserCallbackURL` when not explicitly fixed above. Rebuild the POST JSON with `application/json` so Better Auth keeps its native JSON parsing. Keep Better Auth's origin checks enabled. Configure `logger.log` in `src/auth/server.ts` to replace rejected URL/origin messages and arguments with a generic rejection record; do not rely on `onAPIError.onError` for middleware logs, which are emitted first (`node_modules/better-auth/dist/api/middlewares/origin-check.mjs:43-69, 96-117`; `node_modules/@better-auth/core/dist/env/logger.d.mts:34-44`; `node_modules/better-auth/dist/api/index.mjs:198-222`; route boundary: `app/api/auth/[...all]/route.ts:1-7`).
- Disable Better Auth's token-path-keyed preview limiter with a false wildcard rule and enforce a shared, database-backed IP + constant-label bucket before dispatch; keep Better Auth's database limiter on both POSTs. Use a 60-second preview window in `auth_rate_limit`, within the current 600-second pruning horizon; custom rules replace the matching default, so preserve the request endpoint's default 3 per 60 seconds unless the operator explicitly relaxes it (`node_modules/better-auth/dist/api/rate-limiter/index.mjs:82, 174-195, 249-279, 305-318`; `src/auth/server.ts:79-86`). Always render **“If there’s an account for that address, we’ll send a reset link.”** for known and unknown addresses, including a caught provider timeout.
- No `proxy.ts` exception is needed. Its existing public prefixes are `/sign-in` and descendants, `/sign-up` and descendants, `/invite` and descendants, `/api/auth` and descendants, and `/internal` and descendants. The new views under `/sign-in/` and the native auth endpoints under `/api/auth/` are already covered; paths such as `/sign-in-now` are not. Do not add a broader exception.
- Keep the operator's `npm run auth:password` fallback (`scripts/auth-password.ts`; `docs/DEPLOY.md`, “Accounts”) until a staging delivery has succeeded.

### Test and rollback plan

- Run `npm run cf:build` to check Worker packaging (`package.json:69`) and run `auth-accounts`, `auth-gate`, `auth-safe-next` and `auth-merge`. Add HTTP-level reset cases for identical known/unknown status and copy; a deliberately delayed provider stub where both responses finish before delivery and known/unknown paired response times differ by no more than 250 ms at the median over 20 interleaved pairs (exact equality remains **UNVERIFIED**); a stubbed timeout; no address, URL or token in Worker/app logs; GET preview without consumption; expiry, invalid token and replay; and a stale session refused by an actual protected operation after reset, not merely by checking a cookie.
- With origin checks enabled (`advanced.disableOriginCheck: false`), test both the request POST and preview GET using a different same-origin destination and an untrusted-origin destination; confirm the boundary pins them before Better Auth checks/logs them. Include hostile values for `redirectTo`, `callbackURL`, `errorCallbackURL` and `newUserCallbackURL`; also test a hostile `Referer` with no `Origin` header and a cookie so the Referer fallback runs. Assert none of the hostile values appear in captured Better Auth or app logs.
  Add HTTP-level limit tests for request POSTs, reset POST token attempts, and preview GETs using different tokens to prove the GETs share one token-free database bucket. Check both forms keyboard-only and at 360 px and 390 px viewport widths.
- Stub the selected transport and block its actual egress in tests. `tests/setup/no-network.ts:3-9` intercepts `fetch` only; it does not block transports that use sockets, DNS or another native/network client. Do not send mail from tests.
- The operator alone checks one real inbox in staging, then verifies expiry and replay there. A stubbed delivery is not evidence of inbox delivery.
- Roll back the user-facing entry point and mail delivery together, but keep the HTTP-boundary redemption guard in the rollback build; disabling `sendResetPassword` alone does not disable native `POST /reset-password`, and `revokeSessionsOnPasswordReset` otherwise defaults to false. If reverting to a build without that guard, first invalidate outstanding reset tokens with `DELETE FROM auth_verification WHERE identifier LIKE 'reset-password:%'`; Better Auth stores reset identifiers with that prefix (`node_modules/better-auth/dist/api/routes/password.mjs:75-78, 131-132, 160-162`; `db/migrations/0012_auth.sql:52-61`).
  Verify the actual rollback build with a token issued before rollback and confirm its POST redemption is rejected; if redemption is intentionally left available until expiry instead, keep session revocation enabled and test that token (`node_modules/better-auth/dist/api/routes/password.mjs:135-171`; `node_modules/@better-auth/core/dist/types/init-options.d.mts:783-790`). Keep the operator fallback.

### Risks and open decisions

1. The operator must select and approve the transport, sender domain, test inbox, trusted origin, rate/retry/timeout policy, expiry window and email wording before the code card can start.
2. Better Auth does not promise constant-time responses; delivery must be deferred as a function inside `sendResetPassword`, not by handing Better Auth an already-started promise. Its origin check logs rejected callback and origin/Referer values. Verify field filtering, `logger.log` redaction, Worker invocation log handling and disabled provider click tracking before staging (`node_modules/better-auth/dist/api/routes/password.mjs:88-92`; `node_modules/better-auth/dist/api/middlewares/origin-check.mjs:43-69, 96-117`; `node_modules/@better-auth/core/dist/env/logger.mjs:56-70`; `wrangler.jsonc:20`).
   Whether the logger callback and boundary cover every OpenNext/Worker log sink is **UNVERIFIED**. The reset route can also create a credential login for an account without one; decide whether that is acceptable (`node_modules/better-auth/dist/utils/password.mjs:31-45`). Password reset does not itself establish persistent email verification (`node_modules/better-auth/dist/api/routes/password.mjs:154-171`), so O4's verified-address requirement remains separate.
