# Deploying ifstori

## What this is

The app runs as one Cloudflare Worker, `ifstori`, at https://ifstori.ruddhipanda99.workers.dev (Cloudflare account ruddhipanda99@gmail.com, **Workers Paid**, $5/month, already paid; the Free plan's 10 ms CPU limit can't run this app).
Data lives in Neon Postgres (project `snowy-shape-29389749`, region aws-ap-southeast-1, database `neondb`, default branch `production`) reached through the Hyperdrive config `ifstori-db` (caching off).
Place pictures live in the R2 bucket `ifstori-plates`; long story work goes through the queue `ifstori-work`. Production vars (in `wrangler.jsonc`): `WORLD_EDITING=on`, `STORY_MONTHLY_USD=20`, `SPEND_SITE=cloudflare`, `SITE_USER_DAILY_USD=2` (see "Providers, keys and the monthly budget (BYOK)" below), `BETTER_AUTH_URL=https://ifstori.website`, `BETTER_AUTH_IP_HEADER=cf-connecting-ip`, `SITE_SIGNIN_REQUIRED=on`, `SIGNUP=on`.

Source: GitHub `origin` is https://github.com/rpPanda/interactive-fiction-stori.git. The repository has no deploy workflow, so a deploy runs from a local checkout (see Deploy). Pushing does not deploy.

## First-time setup

1. `npx neonctl@latest login`, then create a Neon project (free tier, 0.5 GB). Put its **direct** (not pooled) connection string in `~/.config/ifstori/deploy.env` (chmod 600) as `CLOUD_DATABASE_URL`. That file also holds `BETTER_AUTH_SECRET` (48 random bytes, base64url) and `WORK_SECRET`; the scripts generate those two on first use and never print them.
2. `npx wrangler login`, then `npm run cloud:setup`. It creates the R2 bucket, the queue and the Hyperdrive config, and writes the Hyperdrive id into `wrangler.jsonc`. Safe to re-run.
3. `npm run cloud:copy -- --yes` migrates the cloud database, **replaces all its data** with the local database's (local Docker must be up), and prints a row-count table. `--allow-local` is only for a local target.
4. `npm run cloud:plates` uploads the drawn pictures from `.data/plates` (set `PLATES_DIR` for another folder; `-- --dry-run` lists first).
5. `export OPENAI_API_KEY=… ANTHROPIC_API_KEY=…`, then `npm run cloud:secrets` sets all four secrets (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `BETTER_AUTH_SECRET`, `WORK_SECRET`). Values are never printed.

## Deploy

Run from a checkout whose gates pass (`npm run typecheck`, `npm run lint`, `npm test`). Then:

1. Migrate the cloud database with the cloud's own connection string. The script prints the migrations it applied, or "database is up to date" when there are none to apply:

   ```
   bash -c 'source scripts/cloud/env.sh && DATABASE_URL="$CLOUD_DATABASE_URL" npm run db:migrate'
   ```

   Migrations are forward-only. Keep each one additive where you can, so the Worker still running before the deploy can read the schema.
2. `npm run deploy` builds with OpenNext and uploads the Worker and its static assets. It does not touch the database, R2 or secrets.
3. Check the site, then `npx wrangler tail` for the consumer's log.

`npm run cf:preview` builds and runs the Worker locally on port 3461 (Hyperdrive points at the local Postgres on 54391).

The latest migrations are `0039_rights_confirmation.sql` and `0040_world_source_embedding.sql`. Migrations 0004 and 0031 are not in the repository (0031 was never used). Migration 0039 closes no existing public world, and its rollout list (`db/rollout/0039-close-unconfirmed-worlds.sql`) is read-only; the migrator does not run it. The cloud database's migration level is not recorded here; step 1 reports it. Apply 0040 before deploying code that reads its indexing reservation table.

## Rolling back

- `npx wrangler deployments list` shows recent versions; `npx wrangler rollback` returns to the previous one (or name a version id).
- The database is **not** rolled back, and migrations are forward-only. A rollback to code older than the schema works only if the migration was additive.
- Migrations are forward-only. The cloud migrate step is step 1 under Deploy. `cloud:copy` also migrates the target, but it wipes the target's data first, so never run it on the live database.
- Restoring data is a different job: see [Recovery drill (O2)](#recovery-drill-o2).

## Recovery drill (O2)

The operator runs this drill. This section only describes it: the drill has not been run. A local rehearsal proves the steps on a local database. It does not prove the provider's restore window, restore speed or escrow custody. Anything that depends on provider behaviour git cannot show is marked **UNVERIFIED: operator to confirm with the provider**.

**`npm run cloud:copy` is never a restore rehearsal.** It wipes its target and loads the local database into it, so it cannot show that a backup restores. Never run it on the live database (see "Rolling back" and "Known limits").

### 1. Inventory

Record a custodian and a recovery method for each row, never a value. No key, password, connection string, restore-target address or restore-point URL goes in this section or in the sign-off record.

**Escrow** means the operator's copy of `~/.config/ifstori/deploy.env`, kept somewhere that survives this machine. DEPLOY.md says that file is the only record of the master key.

| Asset | Where it lives (as far as git shows) | Custodian | Recovery method | Last verified |
| --- | --- | --- | --- | --- |
| Source code | GitHub `origin` and each local checkout (DEPLOY.md, "What this is"). No deploy workflow. |  | Clone from `origin`; `npm run deploy` builds and uploads |  |
| Cloudflare and Neon logins | DEPLOY.md, "First-time setup" (`npx wrangler login`, `npx neonctl@latest login`) |  | UNVERIFIED: operator to confirm with the provider how account access is recovered |  |
| Neon database: branch `production`, database `neondb`, including accounts and sessions (`auth_*` tables) | Named in DEPLOY.md, "What this is". Schema in `db/migrations/`. |  | UNVERIFIED: operator to confirm with the provider the restore window, and whether point-in-time or branch restore is available |  |
| Independent snapshot of the database | None in git. `scripts/cloud-copy.ts` loads the local database into the cloud; it is not a backup of the cloud. |  | Operator to state whether any dump exists outside git. UNVERIFIED: operator to confirm with the provider |  |
| R2 bucket `ifstori-plates`: drawn pictures (places and the other kinds, such as headpieces and frontispieces), each with its rating record | `wrangler.jsonc` (binding `PLATES`); key format in the header of `scripts/cloud-plates.ts`. Local copy: `.data/plates` (git-ignored). |  | `npm run cloud:plates` uploads from a directory (drill step 6). UNVERIFIED: operator to confirm with the provider whether bucket versioning is on |  |
| Shipped covers and place pictures | Tracked in git: `public/covers/` and `public/plates/` |  | Redeploy from the checkout (`npm run deploy`) |  |
| Master images behind the shipped pictures | `.gitignore` (`/.impeccable/assets/`): never committed |  | Operator's machine only, as far as git shows |  |
| Deployment configuration | `wrangler.jsonc`: routes, bindings, queue, vars and the Hyperdrive id |  | `npm run cloud:setup` recreates what is missing and rewrites the Hyperdrive id in `wrangler.jsonc`: review that diff |  |
| Hyperdrive config `ifstori-db` (holds the database connection string) | `scripts/cloud/setup.sh`; DEPLOY.md, "Secrets" |  | `npm run cloud:setup` creates it if missing (needs `CLOUD_DATABASE_URL`). Change it with `npx wrangler hyperdrive update ifstori-db` |  |
| Queue `ifstori-work` (producer binding `WORK`; consumer in the Worker) | `wrangler.jsonc` (`queues`); sends in `src/work/index.ts`; consumer in `cloudflare/worker.ts` |  | Recreated by `npm run cloud:setup`. **Stop and drain: no command in the repository.** UNVERIFIED: operator to confirm with the provider how to pause or remove the consumer, count the messages and purge them |  |
| `KEY_ENCRYPTION_KEY` | `deploy.env`; sent to the Worker by `scripts/cloud/secrets.sh` |  | Escrow. Changing it makes every saved reader key unreadable (DEPLOY.md, "The master key") |  |
| `BETTER_AUTH_SECRET` | `deploy.env`; sent by `scripts/cloud/secrets.sh` |  | Escrow. Changing it signs everyone out (DEPLOY.md, "Secrets") |  |
| `WORK_SECRET` | `deploy.env`; shared by the queue consumer and `/internal/work` |  | Escrow. Change it in one step, because the consumer and `/internal/work` share it (DEPLOY.md, "Secrets") |  |
| `CLOUD_DATABASE_URL` | `deploy.env`; also in the Hyperdrive config |  | Escrow. UNVERIFIED: operator to confirm with the provider whether the connection string can be shown again |  |
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` | Not in git. Exported in the operator's shell when `npm run cloud:secrets` runs. |  | Provider account. UNVERIFIED: operator to confirm with the provider whether an existing key can be recovered or only issued again |  |
| Google sign-in secrets (only if set) | DEPLOY.md, "Accounts" |  | Operator's record |  |

Before a drill, check the escrow copy:

- List the names only: `grep -o '^[A-Z_]*=' <copy>`. The copy must hold `KEY_ENCRYPTION_KEY`, `BETTER_AUTH_SECRET` and `WORK_SECRET`.
- Do not source `scripts/cloud/env.sh` against a copy you have not checked. It appends any missing one of those three secrets to the file it reads, and it sets that file to mode 600. A new `KEY_ENCRYPTION_KEY` makes every saved key unreadable (DEPLOY.md, "The master key").
- On a new machine, the first source creates `~/.config/ifstori/deploy.env` and generates all three. Put the copy in place, or set `CLOUD_ENV_FILE` to it, before the first source.
- A variable already exported in the shell wins over the file. Use a clean shell.
- `scripts/cloud/env.sh` also drops the final `=` of a base64 value, so a loaded key has 43 characters, not 44. The app still opens it. Read a key from the file line, as in drill step 5, not from a sourced environment.

### 2. Targets

Agree these before the drill. A restore point older than the restore window in the inventory cannot meet the targets, whatever is written here.

| Target | Value | Agreed by | Date |
| --- | --- | --- | --- |
| Maximum acceptable data loss (RPO) |  |  |  |
| Recovery time (RTO) |  |  |  |

### 3. The drill

The drill uses synthetic accounts and data only. It uses no reader data, no production secret and no production target, and it changes no budget. The repository has no seed script, so record how you built the synthetic data. Make the world and the edition by a route that makes no model call: a story, a build or a cover is paid work.

1. **Disposable source.** Use a disposable database: the Compose database from `npm run db:up`, or a new one. Set `DATABASE_URL` to it only. `scripts/auth-user.ts` reads `DATABASE_URL` through `createDb`.
   - Make three synthetic accounts with `npm run auth:user -- --email <address> --name <name>`: an author W (add `--author`), and two readers, A and B. Use a test password (`AUTH_PASSWORD`, or the hidden prompt) and addresses that go nowhere.
   - W owns one world (`world.owner_id`). A owns one edition (a `story` row with `reader_id` A) and one library position (a `reader_store` row for A).
   - Make a drill master key with `openssl rand -base64 32`, and keep it in a drill escrow copy. It is not the production key. Start the source with it in `KEY_ENCRYPTION_KEY`.
   - Sign in as A and save a synthetic provider key on `/settings`. Make the value up: it must not be a real key, and it must pass the shape check (12 to 256 printable characters, no spaces; `validKeyShape` in `src/keys/crypto.ts`). Saving calls no provider (`saveReaderKey` in `src/keys/store.ts`). Record the masked hint (`key_hint`) and the row counts, never the value.
2. **Restore point.** Take it after step 1 and record its time. The method is the one in the inventory (UNVERIFIED: operator to confirm with the provider), or for a local rehearsal a dump of the disposable source. Record the time, not an address. Record row counts for `auth_user`, `world`, `story`, `story_chapter`, `reader_store` and `reader_key`.
3. **Isolated target.** Restore into a new, empty database. It is never the production branch, never the `ifstori-db` config, and never a database that holds reader data. Then:
   - No provider keys. For a local target, run the app with `env -u OPENAI_API_KEY -u ANTHROPIC_API_KEY` (`plan/roadmap/EXECUTION.md`, "Hard limits"). For a Worker, set no provider secrets.
   - No mail. The repository has no mail transport yet, and invitations are sent by hand (DEPLOY.md, "Accounts").
   - No live queue. Bind no `WORK` producer to `ifstori-work`, and run no consumer for it. Without a `WORK` binding, `src/work/index.ts` runs work in the same process after the response, so a target with keys could spend.
4. **Verify.** Use a read-only session on the restore target, and keep its address with the operator:

   ```sql
   select name from kysely_migration order by name;
   select name, default_version from pg_available_extensions where name = 'vector';
   select extname from pg_extension where extname = 'vector';
   select owner_id from world where id = '<world id>';
   select reader_id from story where id = '<edition id>';
   select count(*) from story_chapter where story_id = '<edition id>';
   select key from reader_store where user_id = '<A id>';
   ```

   - Schema version: the last name must be the highest-numbered file in `db/migrations/` at the revision you drill against, without `.sql`. Do not run `npm run db:migrate` to check: it applies any pending migration (`scripts/migrate.ts`).
   - Extension: `db/migrations/0001_init.sql` creates `vector`. UNVERIFIED: operator to confirm with the provider that the restore target's project offers it.
   - Ownership: `owner_id` is W's id, and the edition's `reader_id` is A's id.
   - Progress: the chapter count and the library row match the counts from step 2.
   - Authorised read: A signs in, opens `/books`, and opens the edition at `/e/<id>`.
   - Unauthorised refusal: B opens the same edition address and must be refused. Record what the app shows.
5. **Escrow: recover the synthetic key without logging it.**
   - Put the drill escrow copy in place. Read its key with the digest command below, not by sourcing `env.sh` (see the checks in section 1). The drill copy holds the drill key only, with no `CLOUD_DATABASE_URL` line.
   - Check the key by its digest. It does not decrypt, and it prints 16 characters, not the key:

     ```
     grep '^KEY_ENCRYPTION_KEY=' <copy> | cut -d= -f2- | openssl base64 -d | shasum -a 256 | cut -c1-16
     ```

     The output must equal A's `key_kid`: `select key_kid from reader_key where reader_id = '<A id>';`. `e3b0c44298fc1c14` is the digest of empty input. It means the read failed, not a match. The digest is the one `masterKid()` computes in `src/keys/crypto.ts`.
   - On `/settings` as A, the key shows as readable, and its hint matches step 1. `readable` compares the same digest (`src/keys/store.ts`).
   - Negative check: under a throwaway key, A's key must show as not readable, and the page must still load.
   - Once, before the drill, and read-only: run the same digest against the production copy and compare it with `select distinct key_kid from reader_key;`. Record match or no match. More than one value means keys were sealed under more than one master key, and any row sealed under a key other than the copy's cannot be read (DEPLOY.md, "The master key").
   - Never print the key, put it on a command line or paste it into a chat.
   - **This drill does not prove that a ciphertext decrypts.** The app decrypts in `openReaderKey`, for a model call, and in `moveReaderKeys`, for the sign-in merge. Neither can run as a drill check without a provider call or an account merge. Name this as a missing capability in the sign-off, unless you accept the digest check as enough. The unit tests in `tests/keys.test.ts` exercise the code, not the drill.
6. **Missing art and assets.**
   - Missing-art fallback: open a title on the restore target whose picture is absent. It must show its type-only cover, with no error. The picture route answers 404 when a picture is missing (`app/plates/[world]/[place]/route.ts`), and `coverOf` in `lib/titles.ts` shows the type-only cover in its place.
   - Asset restore: copy the drawn pictures from where they are kept (`.data/plates` on the operator's machine, or earlier versions in the bucket if versioning is on: UNVERIFIED) into a scratch folder. Then run `PLATES_DIR=<scratch folder> npm run cloud:plates -- --dry-run`. It lists the files and writes nothing (`scripts/cloud-plates.ts`).
   - Do not upload in the drill. `cloud:plates` writes only to `ifstori-plates`, the production bucket, and the name is fixed in the script. A restore bucket, and a way to point an upload at it, is a missing capability. Name it in the sign-off if there is none.
   - The pictures in `public/` come back with the checkout (see the inventory).
7. **Duplicate jobs, before any worker resumes.**
   - A message can arrive twice. DEPLOY.md ("Queue time limit (A7)") says a cut-off message is delivered again (`max_retries` 1 in `wrangler.jsonc`). A build is protected by its runner's lease (header of `src/work/index.ts`). The `alreadySent` check there lasts 60 seconds in one Worker isolate, so it does not stop duplicates across Workers or after a restore.
   - Before the production consumer runs again, drain or purge `ifstori-work`. Queued story work calls paid models, and its messages may point at rows the restore has rolled back. UNVERIFIED: operator to confirm with the provider how.
   - Do not open a build's reading page, or the author stories page, where `WORK` points at a live queue. Those pages can queue work: `app/worlds/reading/[jobId]/page.tsx` restarts an idle build for a reader who may spend, and `app/worlds/[worldId]/stories/page.tsx` queues stalled candidates.
8. **Record.** The elapsed time from the start of the restore to the last check; the restore point's time; missing records by table, against the counts in step 2; and each check as pass, fail or not run.

### 4. Sign-off record

Keep this in the operator's record, not in git or in a chat:

- Drill date:
- Outcome: pass, pass with gaps, or fail
- Elapsed time, restore point time, missing records by table:
- Observed against the targets in section 2:
- Checks (pass, fail or not run): schema version, extension, ownership, progress, authorised read, refusal, escrow digest, missing-art fallback, asset listing, queue guard
- Missing capabilities named (for example: a decrypt check that makes no provider call, a restore bucket, a queue drain):
- UNVERIFIED steps still open:
- Next rehearsal (date):
- Who may switch traffic to the restored target:
- How to go back to the original target: repoint `ifstori-db` with the original connection string from the escrow copy (`npx wrangler hyperdrive update ifstori-db`, DEPLOY.md, "Secrets"), then check the site. `npx wrangler rollback` changes code only, not data (DEPLOY.md, "Rolling back").
- Operator and date of sign-off:

**If recovery is impossible, pause expansion (new readers, new books or more traffic) and name the missing capability.** The B1 review reads this record (`plan/roadmap/04-operations.md`).

### 5. Limits

- A local rehearsal is evidence for the procedure only.
- The repository has no backup job, no restore script and no seed script. Every step above is manual.
- `npm run key-recall` compares a world with an answer key (`scripts/key-recall.ts`). It does not open or recover keys.
- `npm run spike:queue` sends work to the production queue. It is not part of the drill.

## Secrets

| Secret | Where it comes from | Rotate |
| --- | --- | --- |
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` | your shell when you run `cloud:secrets` | `npx wrangler secret put NAME` |
| `BETTER_AUTH_SECRET` | `deploy.env` | edit `deploy.env`, then `npx wrangler secret put BETTER_AUTH_SECRET`. Everyone is signed out. |
| `WORK_SECRET` | `deploy.env` | same; the queue consumer and `/internal/work` share it, so change it in one step |
| `KEY_ENCRYPTION_KEY` | `deploy.env` | **don't**: it opens every saved reader key (see "The master key" below) |

`CLOUD_DATABASE_URL` is not a Worker secret: it is stored in the Hyperdrive config. To change it, update that config (`npx wrangler hyperdrive update ifstori-db …`).

## Accounts

Migrations 0012 to 0018 (accounts, ownership, reader store, roles) are the account tables. Any later migration follows Deploy step 1, which is the same command:

```
bash -c 'source scripts/cloud/env.sh && DATABASE_URL="$CLOUD_DATABASE_URL" npm run db:migrate'
```

The same pattern runs any script against the cloud database: `scripts/cloud/env.sh` loads `CLOUD_DATABASE_URL` from `deploy.env` into the shell without printing it, and `DATABASE_URL` is what the scripts read. Only the cloud's own tools take that pattern: `db:migrate`, `auth:user`, `auth:grant`, `auth:password`, `cloud:copy` and `spike:report`. Every other script that opens a database (`npm run eval`, `eval:clean`, `botrun`, `bot-run`, `optimize`, `villain`, `material`, `stress`, `bench`, `spike:llm`, `ingest`, `shelve`, `plan-pool`, `play`, `record-agent` and the rest) checks its database first and refuses a `DATABASE_URL` that is not on this machine, that equals `CLOUD_DATABASE_URL` (a tunnel to it written `localhost:5433` there is the same as `127.0.0.1:5433`, `[::1]:5433` or `0.0.0.0:5433` here, and any endpoint on this machine with the port and database of a cloud URL that is itself on this machine is taken for it), or that the driver would send elsewhere than it reads (a host given twice, a list of hosts, a `service`, a `hostaddr`, `PGHOST`, `PGHOSTADDR` or `PGSERVICE` in the environment; `src/db/local-only.ts`), so a shell that sourced `scripts/cloud/env.sh` cannot point them at the cloud.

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
- **OpenAI and Anthropic**: reader stories on the site's keys are held to `STORY_MONTHLY_USD=20` a UTC calendar month, and each reader to `SITE_USER_DAILY_USD` a day. Readers who bring their own key pay their own provider. See "Providers, keys and the monthly budget (BYOK)" below. Book building is capped per book by the author, counts toward the same monthly budget when it is on the site's keys, and is open only to authors.
- **What could cost more**: R2 storage over 10 GB, Queues operations over the included amount, Worker requests/CPU over the plan's included usage, Neon over 0.5 GB or its free compute hours. Pictures are small, so R2 is unlikely to be the first.
- The monthly counter ignores `model_call` rows that `cloud:copy` brings from local (see below), so copying no longer uses up the cloud budget.

## The domain

`ifstori.website` is registered at Namecheap; its nameservers are Cloudflare's (`megan.ns.cloudflare.com`, `nick.ns.cloudflare.com`) and the zone is active on this account. The Worker answers it through two **routes** in `wrangler.jsonc` (`ifstori.website/*` and `www.ifstori.website/*`), not custom domains: the zone already had proxied DNS records for the apex and `www` from the registrar, a custom domain refuses to replace them (and the CLI's login cannot edit DNS), and a route answers ahead of them. `cloudflare/worker.ts` sends `www` to the apex and plain http to https (the session cookie is Secure). Certificates are Cloudflare's, issued by itself. To use a custom domain instead, delete the two A records in the dashboard (DNS → Records), replace the routes with `{ "pattern": "ifstori.website", "custom_domain": true }` and deploy.

First-time domain steps for a new domain: Cloudflare dashboard → Add a domain → Free plan; then at Namecheap → Domain List → Manage → Nameservers → Custom DNS → the two nameservers Cloudflare shows; then add the routes and `npm run deploy`.

## Queue time limit (A7)

Cloudflare documents 15 minutes of wall-clock time for a queue consumer invocation (CPU time is separate: `wrangler.jsonc` sets `cpu_ms` 120000, and waiting costs none). It was measured on this account on 10 December 2026 (the result is below): a 10-minute run held for 10.1 minutes and ended on its own. The book engine's agents needed that number (plan/book-engine/a-foundations.md, A7). The steps below are how it was measured; repeat them only if the consumer's setup changes.

**What the spike is.** The work kind `spike.wallclock` (`src/spike/wallclock.ts`) waits for the minutes it was asked for (15 at most), in steps of 30 seconds, and writes one row to `queue_spike_beat` (migration 0032) at the start and after every step; the last row says `done`. It calls no model and does nothing else. It is started only by `POST /internal/spike`, which answers 404 to everyone but whoever holds `WORK_SECRET` (the script below) or the signed-in superadmin; a reader or an author is refused. It takes one of the queue's two consumer slots (`max_concurrency` 2) while it runs, so start it when nobody is writing a story.

**Run it after the deploy that ships it**

1. Migrate the cloud database first (the new table is additive, so the old Worker ignores it):
   `bash -c 'source scripts/cloud/env.sh && DATABASE_URL="$CLOUD_DATABASE_URL" npm run db:migrate'`
2. `npm run deploy`.
3. Start a 10-minute run (`--minutes 15` tests the documented limit itself; `--step-seconds` changes the heartbeat, 30 by default):
   `bash -c 'source scripts/cloud/env.sh && npm run spike:queue -- --minutes 10'`
   It prints the run id. The same by hand: `curl -X POST https://ifstori.website/internal/spike -H "x-work-secret: $WORK_SECRET" -H "content-type: application/json" -d '{"minutes":10}'`.
4. Wait the minutes, then read the heartbeats (read-only, from `CLOUD_DATABASE_URL`):
   `bash -c 'source scripts/cloud/env.sh && npm run spike:report -- <run id>'` (without an id, the last three runs).
   `npx wrangler tail` shows the consumer's own log meanwhile.
5. Read it. An attempt that ended on its own proves the limit is at least that long. An attempt that stopped without a `done` row was cut off between its last heartbeat and one step later. A cut-off message is normally delivered once more (`max_retries` 1), so a cut-off run shows a second attempt of the same run id that stops at about the same place; that repeat is the evidence that it was the limit and not a one-off crash. Run it again at 15 minutes if the 10-minute run finished.
6. Record the result in the table below, then decide about chunking (next).

**Result (fill in after the run)**

| Date | Run id | Asked for | Held (last heartbeat − first) | Ended on its own? | Limit read |
| --- | --- | --- | --- | --- | --- |
| 10 December 2026 | 7241db80-47d9-44a7-b259-c0e85af25d31 | 10 min | 10.1 min (21 heartbeats, 11:51:42 to 12:01:46 UTC) | Yes, with its `done` row | At least 10.1 min. Chunking stays off (`CHUNK_AGENT_RUNS = false`). |

**If the limit is short: chunking.** A queued agent run does not need the whole limit. `runAgentChunked` (`src/work/chunk.ts`) runs a bounded number of steps (`CHUNK_LIMITS.steps`) or seconds (`CHUNK_LIMITS.seconds`) in a message, then queues the same work item again with `chunk` raised by one. The next message runs the same agent with `reuse` on: every finished step is answered from its stored checkpoint (the model-call cache, A3) at no cost, and the run goes on from the first unfinished step. A step cut off by the time limit is sent again, and no other. The run's dollar cap holds over all the messages (what earlier messages spent is subtracted), and `MAX_CHUNKS` ends a run that never finishes. It is **off**: `CHUNK_AGENT_RUNS` is `false`. Reading the result:

- Held 10 minutes or more: leave it off.
- Under about 5 minutes: set `CHUNK_AGENT_RUNS` to `true` and set `CHUNK_LIMITS.seconds` to about half the limit read, with `steps` such that that many steps fit in it.
- In between: leave it off until an agent run is seen to run long, then decide with the run times in `model_call`.

Whichever agent work kind uses it carries `chunk` in its message and restores in the handler whatever the run depends on that is not in the message (the reader's scope, for one).

**Afterwards.** `queue_spike_beat` and the route can stay; they do nothing unless the owner starts a run. To drop the table: `drop table queue_spike_beat` in a later migration.

## Known limits (from review, not fixed)

- Paid story work on the site's keys is held to `STORY_MONTHLY_USD` by recorded spend plus reservations in the database (`spend_reservation`, taken under an advisory lock), so up to six queue consumers (`max_concurrency` 6 in `wrangler.jsonc`) cannot both pass the check. A reservation that is never released (a crashed Worker, or a release that failed) is not cleaned up by anyone: it stops counting 30 minutes after it was made, and until then it holds its share of the month back. A call that was sent but never priced counts $0.20 against the month.
- A book's build is one queue delivery, and a queue consumer is cut off after 15 minutes. The runner's lease then lapses after a minute and the reading page re-queues the build when someone opens it; with nobody watching, a build longer than 15 minutes waits until the page is opened. A build still held by a runner whose lease has not lapsed is not run twice, but a runner cut off in the middle of a stage can finish that stage's write after another has taken over. Both are the lease design's, noted in review of the invitation work, not fixed. A short book (under about 30,000 words) finishes in one delivery.
- An author promoted to superadmin keeps the payer recorded on a build they started earlier (their own key); new work is on the site's.
- A held database lock uses one pooled connection and its work another; many simultaneous memory jobs on one instance could wait on the pool.
- A cover draw that waits more than a minute for another draw's lock is dropped, and the cover is not drawn until the next ask.
- Replacing a drawn picture writes its rating record before its image in R2 (as on disk); a re-draw under a different rating briefly pairs the old image with the new rating.
- `cloud:copy` truncates every table in the target's `public` schema; the target is meant to be only this app's database. That includes the accounts and sessions: once people have signed up on the cloud site, don't run it (it would replace them with the local database's).
- The $2 reader daily check (`SITE_USER_DAILY_USD`, which production sets to `2`) reads settled spend only. Work admitted at $1.99, or while other work is still in flight, can pass it by one piece of work.
- Site reservations are estimates. An agent step is priced at a 60,000-token overshoot ceiling, and a choices call (output cap 12,000 tokens now) can send more output than it reserved. A crash before a call is metered loses its in-flight charge until its reservation expires, 30 minutes after it was made.
- BYOK work on the same key runs on independent budgets: two runs on one key each have their own, and nothing holds them to a shared total.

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
| `STORY_MONTHLY_USD` | `20` | What the site's keys may spend in a UTC calendar month, counting story work, asks, covers and builds |
| `SPEND_SITE` | `cloudflare` | Names this deployment. Each call it makes writes it to `model_call.site`, and only rows with this value count toward the month |
| `SITE_USER_DAILY_USD` | off unless set; production sets `2` | What one reader may spend of the site's keys in 24 hours. The owner is exempt |

`STORY_DAILY_USD` is removed from the production vars. With `STORY_MONTHLY_USD` set, the daily limit applies only if `STORY_DAILY_USD` is set too. `WORLD_EDITING` is `on`.

Limits set in code, not in `wrangler.jsonc`: `STORY_BEGINS_PER_HOUR` (12 stories begun an hour) and `STORY_WRITING_AT_ONCE` (4 stories written at once) default to those values (`src/story/service.ts`). `PLATE_CAP_USD` (the cover cap, $2, `src/plates/kinds.ts`) is held to the site's month only when the site pays for a cover.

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

Site-paid work reserves its worst case in `spend_reservation` before it starts, under an advisory lock shared by every Worker and queue consumer, so `max_concurrency` (6 in `wrangler.jsonc`) does not change that. A reservation is released when its work ends. If the release fails, it is left alone and expires: a reservation counts only for 30 minutes (`RESERVATION_MINUTES` in `src/llm/spend.ts`), and expired rows are deleted the next time one is made.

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

Calls that were sent but never priced count $0.20 each against the limit and are not in this sum, so the limit can trip slightly before this number reaches 20.
