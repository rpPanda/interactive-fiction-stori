# Deploying ifstori

## What this is

The app runs as one Cloudflare Worker, `ifstori`, at https://ifstori.ruddhipanda99.workers.dev (Cloudflare account ruddhipanda99@gmail.com, **Workers Paid**, $5/month, already paid; the Free plan's 10 ms CPU limit can't run this app).
Data lives in Neon Postgres (project `snowy-shape-29389749`, region aws-ap-southeast-1, database `neondb`, default branch `production`) reached through the Hyperdrive config `ifstori-db` (caching off).
Place pictures live in the R2 bucket `ifstori-plates`; long story work goes through the queue `ifstori-work`. Production vars (in `wrangler.jsonc`): `WORLD_EDITING=on`, `STORY_MONTHLY_USD=10`, `SPEND_SITE=cloudflare`, `SITE_USER_DAILY_USD=0.50` (see "Providers, keys and the monthly budget (BYOK)" below), `BETTER_AUTH_URL=https://ifstori.website`, `BETTER_AUTH_IP_HEADER=cf-connecting-ip`, `SITE_SIGNIN_REQUIRED=on`, `SIGNUP=on`.

## First-time setup

1. `npx neonctl@latest login`, then create a Neon project (free tier, 0.5 GB). Put its **direct** (not pooled) connection string in `~/.config/ifstori/deploy.env` (chmod 600) as `CLOUD_DATABASE_URL`. That file also holds `BETTER_AUTH_SECRET` (48 random bytes, base64url) and `WORK_SECRET`; the scripts generate those two on first use and never print them.
2. `npx wrangler login`, then `npm run cloud:setup`. It creates the R2 bucket, the queue and the Hyperdrive config, and writes the Hyperdrive id into `wrangler.jsonc`. Safe to re-run.
3. `npm run cloud:copy -- --yes` migrates the cloud database, **replaces all its data** with the local database's (local Docker must be up), and prints a row-count table. `--allow-local` is only for a local target.
4. `npm run cloud:plates` uploads the drawn pictures from `.data/plates` (set `PLATES_DIR` for another folder; `-- --dry-run` lists first).
5. `export OPENAI_API_KEY=… ANTHROPIC_API_KEY=…`, then `npm run cloud:secrets` sets all four secrets (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `BETTER_AUTH_SECRET`, `WORK_SECRET`). Values are never printed.

## Deploy

`npm run deploy` builds with OpenNext and uploads the Worker plus static assets. It doesn't touch the database, R2 or secrets.
`npm run cf:preview` builds and runs the Worker locally on port 3461 (Hyperdrive points at the local Postgres on 54391).

## Rolling back

- `npx wrangler deployments list` shows recent versions; `npx wrangler rollback` returns to the previous one (or name a version id).
- The database is **not** rolled back, and migrations are forward-only. A rollback to code older than the schema works only if the migration was additive.
- There is no dedicated cloud migrate command. `cloud:copy` migrates the target but also wipes its data, so don't use it on a live database just to migrate. Run `DATABASE_URL="$CLOUD_DATABASE_URL" npm run db:migrate` instead (`scripts/migrate.ts` reads `DATABASE_URL`). This is read from the code and I haven't run it against the cloud database.

## Secrets

| Secret | Where it comes from | Rotate |
| --- | --- | --- |
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` | your shell when you run `cloud:secrets` | `npx wrangler secret put NAME` |
| `BETTER_AUTH_SECRET` | `deploy.env` | edit `deploy.env`, then `npx wrangler secret put BETTER_AUTH_SECRET`. Everyone is signed out. |
| `WORK_SECRET` | `deploy.env` | same; the queue consumer and `/internal/work` share it, so change it in one step |
| `KEY_ENCRYPTION_KEY` | `deploy.env` | **don't**: it opens every saved reader key (see "The master key" below) |

`CLOUD_DATABASE_URL` is not a Worker secret: it is stored in the Hyperdrive config. To change it, update that config (`npx wrangler hyperdrive update ifstori-db …`).

## Accounts

Migrations 0012-0014 (accounts, ownership, reader store) must be applied to the cloud database **before** the deploy that ships them; the old code ignores the new tables, the new code needs them:

```
bash -c 'source scripts/cloud/env.sh && DATABASE_URL="$CLOUD_DATABASE_URL" npm run db:migrate'
```

The same pattern runs any script against the cloud database: `scripts/cloud/env.sh` loads `CLOUD_DATABASE_URL` from `deploy.env` into the shell without printing it, and `DATABASE_URL` is what the scripts read.

- **Make the owner the superadmin.** Sign up on the site first, then:
  `bash -c 'source scripts/cloud/env.sh && DATABASE_URL="$CLOUD_DATABASE_URL" npm run auth:grant -- you@example.com superadmin'`
  The superadmin also takes every world, book and story nobody owns, and is the only role that is ever made by script alone. Other actions: `revoke-superadmin`, `author`, `revoke-author`, `site-keys`, `revoke-site-keys`.
- **Roles and invitations.** Everyone who signs up is a reader and never sees the author side. The superadmin invites authors at `/admin` (an address in, a one-use link out, good for 7 days; nothing is emailed, so send it yourself), can promote an existing reader there, make an author a reader again, and allow one author at a time to build on the site's keys (the author's own key is the default). Migration 0018 renames the roles (`user` → `reader`, `admin` → `superadmin`) and adds `author_invite`; it is not backward compatible (the Worker before it reads `admin` and writes `user`; after it, `superadmin` and `reader`), so do the cutover in this order to keep the gap to seconds: `npx opennextjs-cloudflare build`, then `npm run db:migrate` against the cloud database, then `npx opennextjs-cloudflare deploy`. Rolling the Worker back past it needs the migration undone by hand (the old role values and check).
- **Reset a forgotten password.** There is no email reset yet:
  `bash -c 'source scripts/cloud/env.sh && DATABASE_URL="$CLOUD_DATABASE_URL" npm run auth:password -- --email reader@example.com'`
  It asks for the new password at a hidden prompt (or reads `AUTH_PASSWORD`) and ends that account's sessions.
- Google sign-in is off until `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set (secrets, via `npx wrangler secret put`).

## Costs

- **Workers Paid, $5/month**: covers the Worker, Hyperdrive, Queues and R2 within their included allowances. Neon is on the free tier. The domain is paid separately at Namecheap.
- **OpenAI and Anthropic**: reader stories on the site's keys are held to `STORY_MONTHLY_USD=10` a UTC calendar month, and each reader to `SITE_USER_DAILY_USD` a day. Readers who bring their own key pay their own provider. See "Providers, keys and the monthly budget (BYOK)" below. Book building is capped per book by the author, counts toward the same monthly budget when it is on the site's keys, and is open only to authors.
- **What could cost more**: R2 storage over 10 GB, Queues operations over the included amount, Worker requests/CPU over the plan's included usage, Neon over 0.5 GB or its free compute hours. Pictures are small, so R2 is unlikely to be the first.
- The monthly counter ignores `model_call` rows that `cloud:copy` brings from local (see below), so copying no longer uses up the cloud budget.

## The domain

`ifstori.website` is registered at Namecheap; its nameservers are Cloudflare's (`megan.ns.cloudflare.com`, `nick.ns.cloudflare.com`) and the zone is active on this account. The Worker answers it through two **routes** in `wrangler.jsonc` (`ifstori.website/*` and `www.ifstori.website/*`), not custom domains: the zone already had proxied DNS records for the apex and `www` from the registrar, a custom domain refuses to replace them (and the CLI's login cannot edit DNS), and a route answers ahead of them. `cloudflare/worker.ts` sends `www` to the apex and plain http to https (the session cookie is Secure). Certificates are Cloudflare's, issued by itself. To use a custom domain instead, delete the two A records in the dashboard (DNS → Records), replace the routes with `{ "pattern": "ifstori.website", "custom_domain": true }` and deploy.

First-time domain steps for a new domain: Cloudflare dashboard → Add a domain → Free plan; then at Namecheap → Domain List → Manage → Nameservers → Custom DNS → the two nameservers Cloudflare shows; then add the routes and `npm run deploy`.

## Known limits (from review, not fixed)

- Paid story work on the site's keys is held to `STORY_MONTHLY_USD` by recorded spend plus reservations in the database (`spend_reservation`, taken under an advisory lock), so two queue consumers (`max_concurrency` 2) cannot both pass the check. A reservation that is never released (a crashed Worker, or a release that failed) is not cleaned up by anyone: it stops counting 30 minutes after it was made, and until then it holds its share of the month back. A call that was sent but never priced counts $0.20 against the month.
- A book's build is one queue delivery, and a queue consumer is cut off after 15 minutes. The runner's lease then lapses after a minute and the reading page re-queues the build when someone opens it; with nobody watching, a build longer than 15 minutes waits until the page is opened. A build still held by a runner whose lease has not lapsed is not run twice, but a runner cut off in the middle of a stage can finish that stage's write after another has taken over. Both are the lease design's, noted in review of the invitation work, not fixed. A short book (under about 30,000 words) finishes in one delivery.
- An author promoted to superadmin keeps the payer recorded on a build they started earlier (their own key); new work is on the site's.
- A held database lock uses one pooled connection and its work another; many simultaneous memory jobs on one instance could wait on the pool.
- A cover draw that waits more than a minute for another draw's lock is dropped, and the cover is not drawn until the next ask.
- Replacing a drawn picture writes its rating record before its image in R2 (as on disk); a re-draw under a different rating briefly pairs the old image with the new rating.
- `cloud:copy` truncates every table in the target's `public` schema; the target is meant to be only this app's database. That includes the accounts and sessions: once people have signed up on the cloud site, don't run it (it would replace them with the local database's).

## What differs from local

- `after()` becomes a queue: story writing is sent to `ifstori-work`, and a consumer runs it through `/internal/work` (checked by `WORK_SECRET`).
- Plates are in R2, not `.data`. The `/_next/image` optimizer runs through the Worker.
- Sign-in is required for everyone (`SITE_SIGNIN_REQUIRED=on`): a visitor without a session is sent to `/sign-in`. Sign-up is open (`SIGNUP=on`; set `SIGNUP=off` in `wrangler.jsonc` and redeploy to close it). Accounts are Better Auth's, in the cloud database (see Accounts).
- `WORLD_EDITING=on`: authors and the superadmin bring in books and build worlds; a book's build is queued work like story writing (`{kind:"build", jobId}` through `ifstori-work` and `/internal/work`; the runner holds a lease on the job, and the reading page re-queues a build whose runner was lost). Author asks and "not quite" proposals still run after the response, within the Worker's 30 seconds. Readers get 404 on every author page. Book building is capped per book by the author, and a build on the site's keys also counts toward `STORY_MONTHLY_USD`.
- Postgres is reached through Hyperdrive, and locks are transaction-level.
- The first request after idle is slower.
- Pages take 1–3 s because every page reads the database from a Worker placed in Singapore.

## Providers, keys and the monthly budget (BYOK)

Readers can save their own OpenAI, Anthropic or OpenCode key on `/settings` and choose models; their spend is theirs. The site's own keys are held to a monthly budget. How it works is in the "Providers, models, keys and the budget" section of `docs/ARCHITECTURE.md`; this section is what to set.

### Variables

Production vars in `wrangler.jsonc`:

| Var | Value | Meaning |
| --- | --- | --- |
| `STORY_MONTHLY_USD` | `10` | What the site's keys may spend in a UTC calendar month, counting story work, asks, covers and builds |
| `SPEND_SITE` | `cloudflare` | Names this deployment. Each call it makes writes it to `model_call.site`, and only rows with this value count toward the month |
| `SITE_USER_DAILY_USD` | off unless set; production sets `0.50` | What one reader may spend of the site's keys in 24 hours. The owner is exempt |

`STORY_DAILY_USD` is removed from the production vars. With `STORY_MONTHLY_USD` set, the daily limit applies only if `STORY_DAILY_USD` is set too. `WORLD_EDITING` is `on`.

### The master key

`KEY_ENCRYPTION_KEY` is a Worker secret: 32 random bytes, base64. It encrypts every saved reader key. Make one and set it once:

```
openssl rand -base64 32 | npx wrangler secret put KEY_ENCRYPTION_KEY
```

You normally don't run that by hand. `scripts/cloud/env.sh`, which every cloud script sources, writes `KEY_ENCRYPTION_KEY=$(openssl rand -base64 32)` into `~/.config/ifstori/deploy.env` the first time it finds none there (as it does for `BETTER_AUTH_SECRET` and `WORK_SECRET`), and never replaces one that exists. `npm run cloud:secrets` (`scripts/cloud/secrets.sh`) then sends it, with `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `BETTER_AUTH_SECRET` and `WORK_SECRET`, in one `wrangler secret bulk`, and stops if any of the five is empty. Keep a copy of `deploy.env`: it is the only record of the master key.

**Do not change it casually.** The secret is the only way to open a saved key. After a change every saved key is unreadable: the settings page shows "enter the key again", stories on those keys fall back to the site's keys and budget, builds on them pause, and each reader has to enter their key again. Nothing is deleted and nothing crashes. Without the secret, `/settings` says keys cannot be saved, and the rest of the site works as before.

### How the monthly counter starts

The counter sums `model_call.cost_usd` where `key_owner` is null (the site's key paid), `site` is `SPEND_SITE`, and the call was made in the current UTC month. Only rows written by the deployed Worker carry `site`. The about $5.32 of calls copied from local by `cloud:copy` have `site` null, so they are not counted, and nothing was deleted. The month therefore starts at $0 on deploy, and resets at 00:00 UTC on the first of each month.

The cover cap `PLATE_CAP_USD` ($2) follows the same rule: it counts site-paid cover rows (`key_owner` null, stage `plate`) with `site` equal to `SPEND_SITE`, so the copied local rows do not count against it on the Worker. It is not windowed by month.

### Reservations

Site-paid work reserves its worst case in `spend_reservation` before it starts, under an advisory lock shared by every Worker and queue consumer, so `max_concurrency` can stay at 2. A reservation is released when its work ends. If the release fails, it is left alone and expires: a reservation counts only for 30 minutes (`RESERVATION_MINUTES` in `src/llm/spend.ts`), and expired rows are deleted the next time one is made.

### Who pays for a build that paused

A build that is paused because building on the site's keys is not open to the account says "Add your own key in Settings to carry on." That is made true by "Carry on" and "Try again": when the reader answering is the reader the job was started for (`build_job.reader_id`) and has a key this server can open, a job paid by the site (`key_owner` null) is switched to their key, in the same update that queues it. The switch goes one way only: a job that already has an owner is never moved to another key, and never back to the site's.

### Checking the month's spend

Against the cloud database (`$CLOUD_DATABASE_URL`):

```sql
select coalesce(sum(cost_usd), 0) as spent_usd
from model_call
where key_owner is null
  and site = 'cloudflare'
  and created_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc';
```

Calls that were sent but never priced count $0.20 each against the limit and are not in this sum, so the limit can trip slightly before this number reaches 10.
