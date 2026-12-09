# Deploying ifstori

## What this is

The app runs as one Cloudflare Worker, `ifstori`, at https://ifstori.ruddhipanda99.workers.dev (Cloudflare account ruddhipanda99@gmail.com, **Workers Paid**, $5/month, already paid; the Free plan's 10 ms CPU limit can't run this app).
Data lives in Neon Postgres (project `snowy-shape-29389749`, region aws-ap-southeast-1, database `neondb`, default branch `production`) reached through the Hyperdrive config `ifstori-db` (caching off).
Place pictures live in the R2 bucket `ifstori-plates`; long story work goes through the queue `ifstori-work`. Production vars (in `wrangler.jsonc`): `WORLD_EDITING=off`, `STORY_DAILY_USD=2`, `BETTER_AUTH_URL=https://ifstori.website`, `BETTER_AUTH_IP_HEADER=cf-connecting-ip`, `SITE_SIGNIN_REQUIRED=on`, `SIGNUP=on`.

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

`CLOUD_DATABASE_URL` is not a Worker secret: it is stored in the Hyperdrive config. To change it, update that config (`npx wrangler hyperdrive update ifstori-db …`).

## Accounts

Migrations 0012-0014 (accounts, ownership, reader store) must be applied to the cloud database **before** the deploy that ships them; the old code ignores the new tables, the new code needs them:

```
bash -c 'source scripts/cloud/env.sh && DATABASE_URL="$CLOUD_DATABASE_URL" npm run db:migrate'
```

The same pattern runs any script against the cloud database: `scripts/cloud/env.sh` loads `CLOUD_DATABASE_URL` from `deploy.env` into the shell without printing it, and `DATABASE_URL` is what the scripts read.

- **Make the owner an admin.** Sign up on the site first, then:
  `bash -c 'source scripts/cloud/env.sh && DATABASE_URL="$CLOUD_DATABASE_URL" npm run auth:grant -- you@example.com admin'`
  An admin also takes every world and book nobody owns. Other actions: `site-keys`, `revoke-site-keys`, `revoke-admin`.
- **Reset a forgotten password.** There is no email reset yet:
  `bash -c 'source scripts/cloud/env.sh && DATABASE_URL="$CLOUD_DATABASE_URL" npm run auth:password -- --email reader@example.com'`
  It asks for the new password at a hidden prompt (or reads `AUTH_PASSWORD`) and ends that account's sessions.
- Google sign-in is off until `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set (secrets, via `npx wrangler secret put`).

## Costs

- **Workers Paid, $5/month**: covers the Worker, Hyperdrive, Queues and R2 within their included allowances. Neon is on the free tier. The domain is paid separately at Namecheap.
- **OpenAI**: reader stories are capped by `STORY_DAILY_USD=2` a day; book building is capped separately, and is off in production anyway.
- **What could cost more**: R2 storage over 10 GB, Queues operations over the included amount, Worker requests/CPU over the plan's included usage, Neon over 0.5 GB or its free compute hours. Pictures are small, so R2 is unlikely to be the first.
- The daily-spend counter sums `model_call` rows, which `cloud:copy` brings from local. Copying right after heavy local use leaves the cloud budget used up for up to 24 h.

## The domain

`ifstori.website` is registered at Namecheap; its nameservers are Cloudflare's (`megan.ns.cloudflare.com`, `nick.ns.cloudflare.com`) and the zone is active on this account. The Worker answers it through two **routes** in `wrangler.jsonc` (`ifstori.website/*` and `www.ifstori.website/*`), not custom domains: the zone already had proxied DNS records for the apex and `www` from the registrar, a custom domain refuses to replace them (and the CLI's login cannot edit DNS), and a route answers ahead of them. `cloudflare/worker.ts` sends `www` to the apex and plain http to https (the session cookie is Secure). Certificates are Cloudflare's, issued by itself. To use a custom domain instead, delete the two A records in the dashboard (DNS → Records), replace the routes with `{ "pattern": "ifstori.website", "custom_domain": true }` and deploy.

First-time domain steps for a new domain: Cloudflare dashboard → Add a domain → Free plan; then at Namecheap → Domain List → Manage → Nameservers → Custom DNS → the two nameservers Cloudflare shows; then add the routes and `npm run deploy`.

## Known limits (from review, not fixed)

- Paid story work is capped per day by reading recorded spend, and reservations are held in each Worker instance. Two queue consumers (`max_concurrency` 2) can both pass the check, so a day can overrun `STORY_DAILY_USD` by about one job's reserve (well under a dollar). Set `max_concurrency` to 1 in `wrangler.jsonc` to rule it out, at the cost of writing one reader's chapter at a time.
- A held database lock uses one pooled connection and its work another; many simultaneous memory jobs on one instance could wait on the pool.
- A cover draw that waits more than a minute for another draw's lock is dropped, and the cover is not drawn until the next ask.
- Replacing a drawn picture writes its rating record before its image in R2 (as on disk); a re-draw under a different rating briefly pairs the old image with the new rating.
- `cloud:copy` truncates every table in the target's `public` schema; the target is meant to be only this app's database. That includes the accounts and sessions: once people have signed up on the cloud site, don't run it (it would replace them with the local database's).

## What differs from local

- `after()` becomes a queue: story writing is sent to `ifstori-work`, and a consumer runs it through `/internal/work` (checked by `WORK_SECRET`).
- Plates are in R2, not `.data`. The `/_next/image` optimizer runs through the Worker.
- Sign-in is required for everyone (`SITE_SIGNIN_REQUIRED=on`): a visitor without a session is sent to `/sign-in`. Sign-up is open (`SIGNUP=on`; set `SIGNUP=off` in `wrangler.jsonc` and redeploy to close it). Accounts are Better Auth's, in the cloud database (see Accounts).
- `WORLD_EDITING=off`: the author pages (`/worlds/new`, `/worlds/reading`) return 404. There are no author tools or book builds in production.
- Postgres is reached through Hyperdrive, and locks are transaction-level.
- The first request after idle is slower.
- Pages take 1–3 s because every page reads the database from a Worker placed in Singapore.
