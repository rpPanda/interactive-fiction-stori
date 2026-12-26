# Deploying ifstori

## What this is

The app runs as one Cloudflare Worker, `ifstori`, at https://ifstori.ruddhipanda99.workers.dev (Cloudflare account ruddhipanda99@gmail.com, **Workers Paid**, $5/month, already paid; the Free plan's 10 ms CPU limit can't run this app).
Data lives in Neon Postgres (project `snowy-shape-29389749`, region aws-ap-southeast-1, database `neondb`, default branch `production`) reached through the Hyperdrive config `ifstori-db` (caching off).
Place pictures live in the R2 bucket `ifstori-plates`; long story work goes through the queue `ifstori-work`. Production vars (in `wrangler.jsonc`): `WORLD_EDITING=on`, `STORY_MONTHLY_USD=20`, `SPEND_SITE=cloudflare`, `SITE_USER_DAILY_USD=2` (see "Providers, keys and the monthly budget (BYOK)" below), `MEMORY_ART_LIVE` unset (off, see `docs/rx/chapter-illustrations.md`), `BETTER_AUTH_URL=https://ifstori.website`, `BETTER_AUTH_IP_HEADER=cf-connecting-ip`, `SITE_SIGNIN_REQUIRED=on`, `SIGNUP=on`.

Source: GitHub `origin` is https://github.com/rpPanda/interactive-fiction-stori.git. The repository has no deploy workflow, so a deploy runs from a local checkout (see Deploy). Pushing does not deploy.

## First-time setup

1. `npx neonctl@latest login`, then create a Neon project (free tier, 0.5 GB). Put its **direct** (not pooled) connection string in `~/.config/ifstori/deploy.env` (chmod 600) as `CLOUD_DATABASE_URL`. That file also holds `BETTER_AUTH_SECRET` (48 random bytes, base64url) and `WORK_SECRET`; the scripts generate those two on first use and never print them.
2. `npx wrangler login`, then `npm run cloud:setup`. It creates the R2 bucket, the queue and the Hyperdrive config, and writes the Hyperdrive id into `wrangler.jsonc`. Safe to re-run.
3. `npm run cloud:copy -- --yes` migrates the cloud database, **replaces all its data** with the local database's (local Docker must be up), and prints a row-count table. `--allow-local` is only for a local target.
4. `npm run cloud:plates` uploads the drawn pictures from `.data/plates` (set `PLATES_DIR` for another folder; `-- --dry-run` lists first). `npm run cloud:story-art` previews the shipped story illustrations from `.data/story-art`; pass `-- --confirm` to upload them to `PLATES` under `story-art/v1/`.
5. `export OPENAI_API_KEY=… ANTHROPIC_API_KEY=…`, then `npm run cloud:secrets` sets all five secrets (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `BETTER_AUTH_SECRET`, `WORK_SECRET`, `KEY_ENCRYPTION_KEY`). Values are never printed.

## Deploy

Run from a checkout whose gates pass (`npm run typecheck`, `npm run lint`, `npm test`). Then:

1. Upload the shipped story illustrations before deploying code that serves them from R2:

   ```
   npm run cloud:story-art
   npm run cloud:story-art -- --confirm
   ```

   The first command is a dry run. Confirm the listed files, run the second, and only then deploy. The old deployment still serves its bundled static assets until the new Worker is deployed; the new route reads the already-uploaded R2 objects. A story-art version is immutable: if any image changes, bump `STORY_ART_VERSION` in `lib/story-art.ts` before uploading, so it is written to a new R2 key and gets a new long-cache address. Keep earlier version keys in R2.
2. Migrate the cloud database with the cloud's own connection string. The script prints the migrations it applied, or "database is up to date" when there are none to apply:

   ```
   bash -c 'source scripts/cloud/env.sh && DATABASE_URL="$CLOUD_DATABASE_URL" npm run db:migrate'
   ```

   Migrations are forward-only. Keep each one additive where you can, so the Worker still running before the deploy can read the schema.
3. `npm run deploy` builds with OpenNext and uploads the Worker and its static assets. It does not touch the database, R2 or secrets.
4. Check the site, then `npx wrangler tail` for the consumer's log.

`npm run cf:build` adds `keepNames: true` because the pinned adapter lets Satori's `sc` collide with Next's PPR resume component; 1.21.1 still lacks the fix and requires Next 16.5.2. After deploy, `curl -s https://ifstori.website/sign-in | grep -c '\$RX('` must print `0`. Remove the patch when a compatible OpenNext release preserves names and passes the local PPR preview.

`npm run cf:preview` builds and runs the Worker locally on port 3461 as `localhost` (Hyperdrive points at the local Postgres on 54391). A local run needs a `.dev.vars` beside `wrangler.jsonc` with a random `BETTER_AUTH_SECRET` of at least 32 characters (`openssl rand -hex 32`), never a production value; without it every page that reads the session fails to render.

Migrations `0049_reading_experience.sql`, `0050_memory_art.sql` and `0051_memory_art_cleanup.sql` (the reader experience) are additive: two columns on `author_story`, four new tables, and triggers, one of which queues a story's private pictures for removal when the story is deleted. The previous Worker runs on the upgraded schema (its full test suite was run against it on 26 December 2026). Apply them before deploying the new code. To roll back, use `npx wrangler rollback` and leave the database as it is. If you revert the code in git instead, keep the three migration files: without them `db:migrate` stops with "previously executed migration 0049_reading_experience is missing". The old code ignores a begun edition's stored look and shows the world's; the new code shows the stored look again. An edition begun while rolled back has none stored, so it keeps the world's look for good.

Migration `0043_ready_email.sql` (O4) adds two columns to `story_plan_pool`: `ready_notice` (text, not null, default `none`, checked against `none`, `pending`, `attempting`, `sent`, `failed`, `cancelled`) and `ready_notice_email` (text, null). It is additive: the previous Worker never names them, and every existing row and insert keeps working. Apply it (step 1) before deploying the new code, which reads both. Rolling the Worker back leaves them unused; nothing needs undoing, and dropping the columns afterwards is also safe. Ready emails and verification links use the same `EMAIL` binding, `MAIL_FROM` and `BETTER_AUTH_URL` as password reset: with either missing the verification button says it is unavailable and a claimed ready email is recorded as failed, not sent later. No new variable or secret.

The migrations before it are `0041_reading_milestone.sql` (additive: one new table and one index) and `0042_guest_edition_consent.sql` (columns and triggers on the world and the story; applied to the cloud database on 2026-12-18), each safe for the Worker still serving to ignore. The same migrate step applies whichever of them are missing. Run the migrate step (step 1) before the deploy (step 2). Migrations 0004 and 0031 are not in the repository (0031 was never used). Migration 0039 closes no existing public world, and its rollout list (`db/rollout/0039-close-unconfirmed-worlds.sql`) is read-only; the migrator does not run it. On 2026-12-16 the cloud database was at 0040 and step 1 applied 0041 for the Phase 0 deploy; step 1 always reports what it applied. Apply 0040 before deploying code that reads its indexing reservation table.

## Rolling back

- `npx wrangler deployments list` shows recent versions; `npx wrangler rollback` returns to the previous one (or name a version id).
- The database is **not** rolled back, and migrations are forward-only. A rollback to code older than the schema works only if the migration was additive.
- Migrations are forward-only. The cloud migrate step is step 1 under Deploy. `cloud:copy` also migrates the target, but it wipes the target's data first, so never run it on the live database.
- Restoring data is a different job: see [Recovery drill (O2)](#recovery-drill-o2).

## Recovery drill (O2)

**Status: local rehearsal written but not run as a recorded drill; cloud drill run on 17 December 2026 with gaps.** The operator's evidence is in section 4; the owner accepted the RPO and RTO targets on 2026-12-17; the owner also decided on 2026-12-17 that the only copy of `deploy.env` stays on the owner's Mac, that only the owner may switch traffic, and that the cloud part of the drill is repeated before the first beta invitations go out. Returning to the original target is still untested. Two independent reviews fixed several rehearsal faults; the remaining issues are listed in section 7 ("Known open issues"). Section 6 is still an untested outline and must not be run without separate authorisation.

This runbook is for the operator. Section 3 is a local rehearsal on the local Compose Postgres; it shows the procedure on scratch data. The cloud drill verified Neon point-in-time branch creation and read-only checks, but not full service recovery, independent snapshots, R2 restore, traffic switching or secret escrow. Section 4 records the verified provider facts and remaining gaps.

**`npm run cloud:copy` is never a restore rehearsal.** It wipes its target and loads the local database into it (see "Rolling back"). Never source `scripts/cloud/env.sh` during the rehearsal: it writes any missing secret into the file it reads.

### 1. Inventory

Record a custodian and a recovery method for each row. Never record a value.

| Asset | Where git shows it | Custodian | Recovery method | Last verified |
| --- | --- | --- | --- | --- |
| Source code | GitHub `origin`; each checkout | Owner / repository maintainer | Clone from `origin`; pass the documented gates; deploy from a reviewed checkout | 2026-12-17 |
| Cloudflare and Neon logins | DEPLOY.md, "First-time setup" | Owner | Owner reauthenticates with each provider. Existing Cloudflare OAuth owner and Neon `DEFAULT` profile worked; no credential values recorded. | 2026-12-17 |
| Neon database `neondb`, branch `production`, with accounts and sessions | DEPLOY.md, "What this is"; schema in `db/migrations/` | Owner | History retention 21,600 seconds (6 hours); organization plan `free` / project subscription `free_v3`; production compute active read/write at 0.25–2 CU, pooler disabled, `suspend_timeout_seconds=0` (global default). Limits: 10 branches and 1 GiB logical size per branch. The drill took 3.136 s for the create response and 118.224 s to the first successful query (operator-observed, not provider readiness). Traffic cutover was not tested. | 2026-12-17 |
| Independent database snapshot | None in git. `scripts/cloud-copy.ts` loads the local database into the cloud; it is not a backup. Neon PIT history is not an independent snapshot. | **Open question for owner:** does an independent snapshot exist, and who holds it? | **UNVERIFIED:** no independent snapshot location or recovery method was verified. | 2026-12-17 |
| R2 bucket `ifstori-plates` (drawn pictures and rating records) | `wrangler.jsonc` binding `PLATES`; local copy `.data/plates` (git-ignored) | Owner (Cloudflare account) | Wrangler reports 28 objects / 25.7 MB, Standard storage in APAC, and only an enabled 7-day incomplete-multipart-abort rule. Versioning, object restore and an independent copy are **UNVERIFIED**; tracked public assets can be redeployed, but this does not restore drawn R2 art. | 2026-12-17 |
| Shipped story covers and place pictures | `PLATES` keys `story-art/v1/<name>.webp`; local source `.data/story-art` (git-ignored) | Owner / repository maintainer | `npm run dev` reads the local source. For release, run the dry-run uploader then its `--confirm` form before deploy. The prior tracked images remain recoverable from the pre-move Git revision; a copy outside Git and R2 is **UNVERIFIED**. | 2026-12-24 |
| Master images behind shipped pictures | `.gitignore`: `/.impeccable/assets/` | **Open question for owner:** who holds the source images and where? | **UNVERIFIED:** source files are not in git; no independent copy was checked. | 2026-12-17 |
| Deployment configuration | `wrangler.jsonc` | Owner (Cloudflare account) | Review and redeploy the checked-in configuration; `npm run cloud:setup` may rewrite the Hyperdrive id and was not run. | 2026-12-17 |
| Worker `ifstori` deployments and versions | `wrangler.jsonc`; DEPLOY.md, "Deploy" and "Rolling back" | Owner (Cloudflare account) | Wrangler reports deployment `8890c1d7-6061-42d2-ae30-4702e6f2683b` at 100% on version 40 (`5fb70644-74d3-471e-a8c7-249ca92a0d69`), created 2026-12-17 10:33:06Z. Version list showed 31–40. Rollback changes code, not data; no deploy or rollback was run. | 2026-12-17 |
| Worker routes | `wrangler.jsonc` declares `ifstori.website/*` and `www.ifstori.website/*` | Owner (Cloudflare account) | The deployed route attachment is **UNVERIFIED**: Wrangler 4.172.1 exposed no read-only route-list command. No route or DNS change was made. | 2026-12-17 |
| Hyperdrive config `ifstori-db` | `wrangler.jsonc`; `scripts/cloud/setup.sh`; DEPLOY.md, "Secrets" | Owner (Cloudflare account) | Wrangler confirms the config exists, uses `neondb`, has caching disabled and origin connection limit 60. Its connection string was not recorded. A target switch remains live-only (section 6), and the original-string escrow is **UNVERIFIED**. | 2026-12-17 |
| Queue `ifstori-work` | `wrangler.jsonc` `queues`; `src/work/index.ts`; `cloudflare/worker.ts` | Owner (Cloudflare account) | One producer and one consumer (`worker:ifstori`); batch size 1, max retries 1, max concurrency 6, max wait 5 s, retry delay 0. No queue-level dedup setting or backlog/in-flight count was exposed. Reconciliation and resume behavior remain **UNVERIFIED** (section 6). | 2026-12-17 |
| `KEY_ENCRYPTION_KEY` | Documented escrow copy of `deploy.env`; `scripts/cloud/secrets.sh`; Wrangler lists the secret name only | Owner. Single copy: `~/.config/ifstori/deploy.env` on the owner's Mac; no off-machine copy (owner's choice, 2026-12-17). | **Accepted risk, no second copy:** if that file or the Mac is lost, saved reader keys become unreadable and their holders must re-enter them. Synthetic-value decryption is described in section 3 but has no recorded run; UNVERIFIED. No production key or value was read. | 2026-12-17 |
| `BETTER_AUTH_SECRET`, `WORK_SECRET` | Documented escrow copy of `deploy.env`; Wrangler lists secret names only | Owner; same single copy on the owner's Mac (no off-machine copy) | **UNVERIFIED:** intended recovery is from the owner-held copy, which exists only on the owner's Mac. Rotating the auth secret signs users out; `WORK_SECRET` must change with the consumer. No rotation was attempted. | 2026-12-17 |
| `CLOUD_DATABASE_URL` | Documented escrow copy; Hyperdrive config `ifstori-db` | Owner; same single copy on the owner's Mac (no off-machine copy) | **UNVERIFIED:** connection strings were used transiently for read-only queries and were not saved or recorded. A live Hyperdrive update is described in section 6; none was made. | 2026-12-17 |
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` | Not in git; Wrangler lists secret names only | Owner and the respective provider accounts | **UNVERIFIED:** recovery/re-issue at the provider; syncing a value to the Worker is a write and was not attempted. | 2026-12-17 |

On 2026-12-17 the owner chose to keep only the copy of `~/.config/ifstori/deploy.env` on the owner's Mac. There is no off-machine escrow; this is an accepted risk, not a verified recovery path. DEPLOY.md describes this as the only record of the master key. Before relying on the file, list its names only (`grep -o '^[A-Z_]*=' <copy>`) and check that `KEY_ENCRYPTION_KEY` is there.

### 2. Targets

| Target | Value | Agreed by | Date |
| --- | --- | --- | --- |
| Maximum acceptable data loss (RPO) | **ACCEPTED:** at most 1 hour. This is within the verified 6-hour Neon history window; the drill restored to a point 31 min 10 s before the create request, but did not quantify post-point missing records. With no independent snapshot, an incident discovered more than 6 hours after the damage cannot be restored from Neon history: that data is lost (UNVERIFIED alternatives: none). | Owner | 2026-12-17 |
| Recovery time (RTO) | **ACCEPTED:** at most 5 minutes to a queryable Neon target. Measured twice from the create request to the first successful query: 118.224 s (first drill) and **212.816 s** (rerun, `SELECT 1` on the direct read-only endpoint). Both are within the 5-minute RTO; the spread shows it is not a guaranteed figure. Full Worker, queue and traffic recovery was not tested. | Owner | 2026-12-17 |

### 3. Local rehearsal

Scope: one scratch role and two scratch databases on the local Compose Postgres (`127.0.0.1:54391`, started by `npm run db:up`). Nothing touches the shared `eoo` database, the cloud or a provider.

- Every database command runs through `drill` below. It is the only path to a database.
- Provider variables are unset by `env -i`. They are `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `LLM_PRIMARY_API_KEY`, `LLM_FALLBACK_API_KEY`, and the `LLM_PRIMARY_*` and `LLM_FALLBACK_*` overrides (`src/llm/providers.ts`). Check with `git grep -n -E "LLM_(PRIMARY|FALLBACK)_|OPENAI_API_KEY|ANTHROPIC_API_KEY" -- app src lib cloudflare scripts components`.
- Block provider egress for each process by your own method (no network, or a firewall rule). The rehearsal does not test that block.
- Never open `/settings` or press "Test key" on a drill app: they call the provider.
- No step starts a story, a build or a cover.

**3.1 The wrapper.** Save this as `.data/drill/wrapper.sh` (git-ignored). In each shell, run `. .data/drill/wrapper.sh` and then `export DRILL_DIR="$(mktemp -d)"`, before any step. The directory is private and holds every secret. The wrapper never reads a URL from you: it builds the URL from the names file and refuses anything not in the exact pinned shape. It then runs the command with only `PATH` and `DATABASE_URL`.

```bash
# Sourced once. $DRILL_DIR is private (mktemp -d) and holds the names file and every secret.
drill_url() {  # the URL for one mode, built only from the names file
  ( . "$DRILL_DIR/names"
    case "$1" in
      src) printf 'postgres://%s:%s@127.0.0.1:54391/%s' "$ROLE" "$PW" "$SRC" ;;
      tgt) printf 'postgres://%s:%s@127.0.0.1:54391/%s' "$ROLE" "$PW" "$TGT" ;;
      admin) printf 'postgres://eoo:eoo@127.0.0.1:54391/postgres' ;;
      *) exit 1 ;;
    esac )
}

drill_accepts() {  # drill_accepts <url> <mode>: exact shape only, or refuse
  node -e '
    const [url, mode] = process.argv.slice(1);
    const n = Object.fromEntries(require("fs").readFileSync(process.env.DRILL_DIR + "/names", "utf8").trim().split("\n").map((l) => l.split("=")));
    const db = { src: n.SRC, tgt: n.TGT, admin: "postgres" }[mode];
    const user = mode === "admin" ? "eoo" : n.ROLE;
    const pass = mode === "admin" ? "eoo" : n.PW;
    let u;
    try { u = new URL(url); } catch { process.exit(1); }
    const exact = db && u.protocol === "postgres:" && u.hostname === "127.0.0.1" && u.port === "54391"
      && u.username === user && u.password === pass && u.pathname === "/" + db && u.search === "" && u.hash === ""
      && url.split("@").length === 2;
    process.exit(exact ? 0 : 1);
  ' "$1" "$2"
}

drill() {  # drill src|tgt|admin -- command [args]: the only way the drill reaches a database
  local mode="$1" url
  shift; [ "$1" = "--" ] && shift
  url=$(drill_url "$mode") && drill_accepts "$url" "$mode" || { echo "refused" >&2; return 1; }
  env -i PATH="$PATH" DATABASE_URL="$url" "$@"
}
```

Tested: it accepts the three pinned names; it refuses a different `drill_` name, another port, a `?host=` query, hostname and userinfo lookalikes, `localhost`, the Compose `eoo` database, and the target name in source mode.

**3.2 Steps.** Run them in order in one shell with `DRILL_DIR` set.

1. Names and scratch databases. `admin` is the only mode for the Compose superuser, and it is used only here and in step 11:

   ```bash
   umask 077
   STAMP=$(date +%s)
   { echo "ROLE=drill_$STAMP"; echo "PW=$(openssl rand -hex 16)"; echo "SRC=drill_src_$STAMP"; echo "TGT=drill_tgt_$STAMP"; } > "$DRILL_DIR/names"
   . "$DRILL_DIR/names"
   drill admin -- sh -c 'psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f -' <<SQL
   create role $ROLE login password '$PW';
   create database $SRC owner $ROLE;
   create database $TGT owner $ROLE;
   \c $SRC
   create extension if not exists vector;
   \c $TGT
   create extension if not exists vector;
   SQL
   ```

2. Migrate the source. This applies every file in `db/migrations/`:

   ```bash
   drill src -- npm run -s db:migrate
   ```

3. Synthetic accounts: an author W and readers A and B. The password is a throwaway kept in a private file:

   ```bash
   (umask 077; printf '%s\n' "$(openssl rand -hex 12)" > "$DRILL_DIR/pw-a")
   for spec in "author@drill.invalid|Drill author|--author" "reader-a@drill.invalid|Drill reader A|" "reader-b@drill.invalid|Drill reader B|"; do
     IFS='|' read -r email name flag <<EOF
   $spec
   EOF
     drill src -- env BETTER_AUTH_URL=http://localhost:3000 AUTH_PASSWORD="$(cat "$DRILL_DIR/pw-a")" npm run -s auth:user -- --email "$email" --name "$name" $flag
   done
   ids=$(drill src -- sh -c 'psql "$DATABASE_URL" -At -c "select email, id from auth_user order by email"')
   AUTHOR_ID=$(printf '%s\n' "$ids" | awk -F'|' '$1=="author@drill.invalid"{print $2}')
   READ_A=$(printf '%s\n' "$ids" | awk -F'|' '$1=="reader-a@drill.invalid"{print $2}')
   ```

4. Keys: the drill key, a wrong key for the negative check, and the synthetic value. None is printed:

   ```bash
   (umask 077; printf 'KEY_ENCRYPTION_KEY=%s\n' "$(openssl rand -base64 32)" > "$DRILL_DIR/key.env")
   (umask 077; printf 'KEY_ENCRYPTION_KEY=%s\n' "$(openssl rand -base64 32)" > "$DRILL_DIR/wrong.env")
   (umask 077; printf 'drill-%s\n' "$(openssl rand -hex 12)" > "$DRILL_DIR/expected")
   ```

5. Seed (appendix, `.data/drill/seed.ts`; no model call). It makes one public world owned by W, one private edition owned by A with one completed chapter, A's saved key, and A's library position. It writes only ids and `readAt` to `.data/drill/record.json`. Expect `seeded: …` and exit 0:

   ```bash
   drill src -- npx tsx .data/drill/seed.ts "$DRILL_DIR/key.env" "$DRILL_DIR/expected" "$AUTHOR_ID" "$READ_A"; echo "seed exit $?"
   ```

6. Restore point. Count first, then record the time to the millisecond, then dump. The dump runs in the Compose container, because the host `pg_dump` is version 14 and cannot read PostgreSQL 18. It uses the same names, and no URL:

   ```bash
   cat > "$DRILL_DIR/counts.sql" <<'SQL'
   select 'migrations', count(*) from kysely_migration;
   select 'world', count(*) from world;
   select 'story', count(*) from story;
   select 'complete_chapters', count(*) from story_chapter where complete;
   select 'reader_key', count(*) from reader_key;
   select 'reader_store', count(*) from reader_store;
   select 'auth_user', count(*) from auth_user;
   SQL
   drill src -- sh -c 'psql "$DATABASE_URL" -At -f -' < "$DRILL_DIR/counts.sql" > "$DRILL_DIR/counts.restore-point"
   RP=$(node -e 'console.log(new Date().toISOString())')
   docker exec edition-of-one-db-1 pg_dump -U "$ROLE" -d "$SRC" -Fc --no-owner --no-privileges > "$DRILL_DIR/dump"
   echo "restore point (UTC): $RP; dump exit $?"
   ```

7. Post-restore-point change, which stands for data written before the incident. Record the incident time, then the counts:

   ```bash
   drill src -- sh -c 'psql "$DATABASE_URL" -q -v ON_ERROR_STOP=1 -f -' <<SQL
   insert into reader_store (user_id, key, value, read_at) values ('$READ_A', 'eoo:place:drill-after-snapshot', '{"storyId":"00000000-0000-4000-8000-000000000001","at":"1.9","readAt":1}', 1);
   SQL
   INCIDENT=$(node -e 'console.log(new Date().toISOString())')
   drill src -- sh -c 'psql "$DATABASE_URL" -At -f -' < "$DRILL_DIR/counts.sql" > "$DRILL_DIR/counts.incident"
   ```

8. Restore into the target. The list is the table of contents minus one line, `COMMENT - EXTENSION vector`, which needs an ownership the scratch role does not have. Removing it leaves 334 of 335 lines in the rehearsal. `--exit-on-error` stops at the first error, so the exit code is the result:

   ```bash
   docker cp "$DRILL_DIR/dump" edition-of-one-db-1:/tmp/drill.dump
   docker exec edition-of-one-db-1 pg_restore -l /tmp/drill.dump > "$DRILL_DIR/toc"
   grep -v -F "COMMENT - EXTENSION vector" "$DRILL_DIR/toc" > "$DRILL_DIR/toc.filtered"
   docker cp "$DRILL_DIR/toc.filtered" edition-of-one-db-1:/tmp/drill.toc
   docker exec edition-of-one-db-1 pg_restore --exit-on-error --no-owner --no-privileges -L /tmp/drill.toc -U "$ROLE" -d "$TGT" /tmp/drill.dump
   echo "restore exit $?"
   docker exec edition-of-one-db-1 rm -f /tmp/drill.dump /tmp/drill.toc
   ```

9. Checks on the target:

   ```bash
   drill tgt -- sh -c 'psql "$DATABASE_URL" -At -f -' < "$DRILL_DIR/counts.sql" > "$DRILL_DIR/counts.tgt"
   diff "$DRILL_DIR/counts.restore-point" "$DRILL_DIR/counts.tgt" && echo "counts: equal to the restore point"
   STORY=$(node -p 'require("./.data/drill/record.json").storyId')
   READAT=$(node -p 'require("./.data/drill/record.json").readAt')
   drill tgt -- sh -c 'psql "$DATABASE_URL" -At -f -' <<SQL
   select (value::jsonb ->> 'storyId') = '$STORY' and (value::jsonb ->> 'at') = '1.4' and (value::jsonb ->> 'readAt')::bigint = $READAT from reader_store where user_id = '$READ_A' and key = 'eoo:place:drill-tale';
   SQL
   drill tgt -- npx tsx .data/drill/check-key.ts "$DRILL_DIR/key.env" "$DRILL_DIR/expected" "$READ_A"; echo "decrypt, drill key: exit $?"
   drill tgt -- npx tsx .data/drill/check-key.ts "$DRILL_DIR/wrong.env" "$DRILL_DIR/expected" "$READ_A"; echo "decrypt, wrong key: exit $?"
   ```

   The check script (appendix) prints `PASS` and exits 0, or prints `FAIL` and exits 1. On a mismatch, `openReaderKey` may first print one warning, `reader key unreadable`, which carries no key material.

10. Browser checks. Not run in this rehearsal. Launch with `drill tgt -- env BETTER_AUTH_URL=http://localhost:3000 BETTER_AUTH_SECRET="$(openssl rand -hex 24)" npm run dev`, with egress blocked by your method. Sign in as A (password in `$DRILL_DIR/pw-a`) and open `http://localhost:3000/e/$STORY`: the edition must show. Sign in as B and open the same address: it must return not found, because `readableStory` admits a story id only for its owner (`src/auth/access.ts`). Never open `/settings`.

11. Cleanup. Before any drop, the operator states the target and checks each item below, and writes the results into the sign-off record (section 4). A check that does not match what steps 1 to 10 recorded stops the cleanup: drop nothing, and record the difference.

    - **Host.** Both modes reach only `127.0.0.1:54391` (`drill_url`). Before any drop, `docker context show` must print the local context recorded in the sign-off record, and `docker context inspect --format '{{.Endpoints.docker.Host}}'` must print a local `unix://` socket; a remote context stops the cleanup. The container publishing that port must be the local Compose instance: `docker compose ps -q db` and `docker ps --filter publish=54391 -q` must print the same single id.
    - **Database.** `drill admin` connects to database `postgres`, and the drops run from it. Check with `drill admin -- sh -c 'psql "$DATABASE_URL" -At -c "select current_database()"'`, which must print `postgres`.
    - **Names.** The drops below use `$ROLE`, `$SRC` and `$TGT` as they are in this shell, so each must equal the name step 1 wrote for this run's `$STAMP`, and the names file must say the same. Run this, and stop unless it prints `names match`:

      ```bash
      test "$ROLE" = "drill_$STAMP" && test "$SRC" = "drill_src_$STAMP" && test "$TGT" = "drill_tgt_$STAMP" && test "$ROLE" = "$(sed -n 's/^ROLE=//p' "$DRILL_DIR/names")" && test "$SRC" = "$(sed -n 's/^SRC=//p' "$DRILL_DIR/names")" && test "$TGT" = "$(sed -n 's/^TGT=//p' "$DRILL_DIR/names")" && echo "names match"
      ```

      The password line is neither compared nor printed.
    - **Existence.** `select datname from pg_database where datname like 'drill%'` and `select rolname from pg_roles where rolname like 'drill%'` must include `$SRC`, `$TGT` and `$ROLE`. Any other `drill_` name belongs to an earlier run: leave it, and record it.
    - **Directories.** `echo "$DRILL_DIR"` is the directory `mktemp -d` made in this shell, and `.data/drill` holds only this drill's scripts.

    When every item matches, run:

    ```bash
    drill admin -- sh -c 'psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f -' <<SQL
    drop database if exists $SRC;
    drop database if exists $TGT;
    drop role if exists $ROLE;
    SQL
    rm -rf "$DRILL_DIR" .data/drill
    ```

12. Record. The pass criteria are: restore exit 0; counts equal to the restore point; the library value check `t`; decrypt `PASS` with exit 0 for the drill key; decrypt `FAIL` with exit 1 for the wrong key. Data loss is the window from the restore point to the incident, which is `RP` to `INCIDENT`, and the lost rows are the `reader_store` keys on the source at the incident that are absent on the target. The check is the key-list difference, and `updated_at > RP` is a cross-check only: a row written in the few milliseconds before the dump can be in the dump. In the rehearsal the lost row is `eoo:place:drill-after-snapshot`.

### 4. Sign-off record

This section records only non-sensitive cloud-drill evidence. Never record a connection string, password, token, secret value, row contents, email or reader data. For a cloud run, use aggregate counts only; the local rehearsal's synthetic lost-key list is not a cloud-data format. The owner's sign-off is intentionally left blank.

- Date, operator, and mode (rehearsal, or live if separately authorised):
- Restore point and incident time (UTC, from step 6 and step 7); lost rows (keys):
- Restore exit code; counts; library value; decrypt with the drill key; decrypt with the wrong key:
- Not covered by this drill (section 7) that you did not check:
- UNVERIFIED steps still open:
- Next rehearsal: the cloud part is repeated before the first beta invitations go out (owner, 2026-12-17); who may switch traffic: the owner only (2026-12-17); how to go back: section 6, step 9 (untested):
- **Overall outcome: pass, pass with gaps, or fail.**

**If recovery is impossible, pause expansion (new readers, new books or more traffic) and name the missing capability.** The B1 review reads this record (`plan/roadmap/04-operations.md`).

#### Cloud drill record — 17 December 2026

- **Operator / mode:** OpenCode operator, under the owner's 2026-12-17 authorisation; read-only inventory plus one disposable Neon branch. No production data writes, migration, app/Worker/Hyperdrive/queue/route/secret change, email or paid model call.
- **Restore point / target:** `production` at `2026-12-17T10:42:00Z` (31 min 10 s before the create request). Created `drill-o2-20261217` from production as a read-only compute (0.25 CU); Neon branch id `br-icy-cell-biued76z`. The create command returned in **3.136 s** while the branch was still initializing. The first successful `SELECT 1` completed **118.224 s** after the request (about 11:15:08Z). One earlier psql invocation mistakenly treated the connection URI as a local database name and hit a local socket; the measured 118.224 s is operator-observed time to first success, not a provider-only readiness measurement.
- **Read-only checks:** `psql` used the branch's read-only endpoint, `default_transaction_read_only=on`, `BEGIN READ ONLY` and a 60-second statement timeout. Both target and production reported latest migration `0041_reading_milestone` and `vector` available. Counts at or before the restore point matched: `operation` 4,479; `story_operation` 12; `reader_world_operation` 0 on each. These are append-only tables; no row contents were selected or saved.
- **Negative check:** one deliberately wrong password on the drill branch was refused (psql exit 2). No production credential was changed.
- **Cleanup proof:** deleted only branch id `br-icy-cell-biued76z`; a subsequent `neonctl branches list` showed only `production`.
- **Other inventory:** Neon history retention 21,600 seconds (6 hours); organization plan `free` / project subscription `free_v3`; one of 10 allowed branches; 1 GiB branch logical-size limit; production compute active, read/write, 0.25–2 CU in `aws-ap-southeast-1`, pooler disabled (`suspend_timeout_seconds=0`, Neon global default). Cloudflare reported deployment version 40 at 100%. R2 reported 28 objects / 25.7 MB and an incomplete-multipart-abort rule after 7 days. Queue settings and remaining gaps are recorded in sections 1 and 6.
- **Still unverified:** independent snapshots; R2 versioning, durability evidence and object restoration; missing-art fallback; live route attachment; queue backlog/in-flight state, quiescence and universal duplicate prevention; Hyperdrive target switch and return; escrow custody and full-service recovery time; on the cloud target, synthetic accounts, ownership, progress, an authorised app read and an unauthorised app refusal (the wrong-password check is database-level only). Synthetic-value decryption is described in section 3 but has no recorded run; UNVERIFIED. No live saved key was decrypted.
- **Operator outcome:** pass with gaps. **Owner decisions on 2026-12-17 (recorded at the owner's word in chat):** accepted the RPO and RTO targets; keeps the only copy of `deploy.env` on the owner's Mac (no off-machine copy, accepted risk); only the owner may switch traffic; the cloud part of the drill is repeated before the first beta invitations go out. **Still open:** how to return to the original target (section 6, step 9, untested). Full sign-off of the drill stays open until that rerun.
- **Earlier failed attempt (17 December 2026):** `branches get` by name resolved through `GET https://console.neon.tech/api/v2/projects/snowy-shape-29389749/branches?limit=100`, intending to read `current_state`; the CLI returned “Could not reach the Neon API. Please check your internet connection and try again. If your connection is fine and this keeps happening, check https://neonstatus.com for ongoing incidents.” before a response. No branch query succeeded; the branch was deleted.
- **Cloud rerun — 17 December 2026:** repeated the read-only inventory (history retention 21,600 seconds; branch list before: `production` only) and created one disposable read-only branch, `drill-o2-20261217-1421`, from `production` (requested PIT `2026-12-17T14:17:21Z`; Neon reported parent point `2026-12-17T14:16:14Z`). No production data was written.
- **Read-only checks / RTO:** bypassed branch-name API polling and used the returned read-only endpoint host directly. The first successful read-only `SELECT 1` was at `2026-12-17T14:24:54.877Z`, **212.816 s** from the create request at `2026-12-17T14:21:22.061Z`; the 5-minute RTO was met. Both branch and production reported `default_transaction_read_only=on` and latest migration `0041_reading_milestone`.
- **Counts:** branch at `2026-12-17T14:25:30.429Z` and production at `2026-12-17T14:25:33.427Z` (same UTC minute): `auth_user` 6 vs 6, `story` 7 vs 7, `model_call` 1,897 vs 1,897, `reading_milestone` 2 vs 2, `auth_verification` 0 vs 0. Totals matched; a PIT branch can differ from current production if site writes occur after its parent point, so these are the observed aggregates, not a claim about intervening writes.
- **Cleanup / gaps:** deleted the branch; branch list after contained only `production`. **Not tested:** R2 restore, traffic switch, independent snapshot, return to the original target (section 6, step 9). **Outcome:** pass with gaps; full service recovery and sign-off remain open.

### 5. Production key check (optional, read-only)

Use an approved read-only role or transaction on the production database. Only if the owner confirms access to the production escrow copy, read its key line from the file (never `env.sh`), run `select distinct key_kid from reader_key;`, and record the aggregate only: match, no match, or no rows (inconclusive). A match identifies the key that sealed the stored rows, not the current Worker secret. Whether a Worker secret can be read back is UNVERIFIED: operator to confirm with the provider.

### 6. Operator-only incident checklist (live; needs separate authorisation)

Nothing here is part of the rehearsal. Every step changes the production queue, Hyperdrive or traffic. Pause/resume, quiescence, backlog verification, Hyperdrive switching and traffic recovery remain **UNVERIFIED** and need separate authorisation. Command names and arguments come from the installed wrangler 4.172.1 source (`node_modules/wrangler/wrangler-dist/cli.js`), not from running them: `queues pause-delivery`, `resume-delivery`, `purge` (interactive: you type the queue name to confirm; `--force` skips that prompt), `info` (configuration only: it does not report backlog or in-flight deliveries), and `hyperdrive update <config id> --connection-string` (the config id is in `wrangler.jsonc`; the string comes from the escrow copy and must not go in the record).

**Read-only queue check (17 December 2026):** Wrangler reports one consumer with batch size 1, max retries 1, max concurrency 6, max wait 5 seconds and retry delay 0; it exposed no deduplication setting, backlog or in-flight count. The Worker acknowledges after a successful response and retries on an error. Application code has a 60-second per-isolate send-dedupe map, and build jobs use a database lease; neither proves that every work kind is safe from duplicate delivery after restore/resume. Reconcile pending database work and establish provider quiescence before resuming; do not assume the consumer settings prevent duplicates.

1. Stop new sends. Every queue send goes through `src/work/index.ts`, and some page loads send too (section 3, step 10). Stop those paths first. UNVERIFIED: how.
2. Pause delivery: `npx wrangler queues pause-delivery ifstori-work`. UNVERIFIED: what happens to messages already in flight.
3. Establish quiescence with the provider: no delivery in progress and no new sends. UNVERIFIED: the provider's signal. `npx wrangler tail` shows logs only. Record each message's kind and id before anything is removed. Do not run a consumer to clear the backlog: it executes the messages, and story work calls paid models.
4. Purge after step 3: `npx wrangler queues purge ifstori-work`, and type the queue name to confirm.
5. Verify the backlog is empty. UNVERIFIED: how; `info` will not show it.
6. Reconcile restored pending work before any consumer resumes: on the restored database, list the rows that record pending work and decide each one: `build_job`, `author_story` and `story_plan_pool` rows (`src/db/types.ts`) and chapters holding a lease (`story_chapter.lease_until`). `story` has no status of its own.
7. Switch the database, if needed, while the consumer is still paused: `npx wrangler hyperdrive update <config id> --connection-string <the restored target's string, from the operator's record>`. A site that answers does not show which database it reads: before anything resumes, make a read that only the restored target can answer (for example a synthetic record that exists only there).
8. Resume only after steps 5 to 7: `npx wrangler queues resume-delivery ifstori-work`, re-enable the producers, then watch `npx wrangler tail`.
9. To switch back, repeat steps 1 to 5 (stop producers, pause, quiescence, empty backlog) before running `hyperdrive update` with the original string, then repeat the target-specific read of step 7 against the original. Code rollback is separate: `npx wrangler rollback` changes code, never data.

### 7. Known open issues and what is not covered

Known open issues in the rehearsal (found by the last review, not fixed; the operator reviews these before running section 3):

- The `drill` wrapper checks the URL it generates, not every connection. A leading `VAR=value` among its arguments could replace the checked URL, it reads the names file as shell code, `psql` is not run with `-X`, and the Docker commands follow whichever Docker context is active. Validate the names file as data, run `psql -X`, and confirm that the port and the container are the same local Compose instance.
- The restore filter drops lines by substring, so an extension whose name begins with `vector` would also be dropped; match the exact `COMMENT - EXTENSION vector` entry, count the lines removed and stop on every failed step (the copy, the list, the filter, the restore); use a fresh container path per run.
- `env -i` does not stop the app reading `.env*` files in the checkout (provider and Google credentials). Run the app from a checkout with none, and keep egress blocked.
- The evidence step records counts, not the key lists the data-loss computation needs, and cleans up before recording. Capture the incident and target key lists, compare them and write the result down before cleanup.
- Section 6 is an outline for an operator with separate authorisation, not a tested procedure. Which database a deployment reads, and whether the queue is quiet, cannot be established from the commands named there.

Not covered by this drill:

- Browser checks (section 3, steps 10 and 11): not run here.
- Picture rendering after restoring art: a title's picture needs a place entity created through the world's edit log, matched on the opening line at the plan's sequence (`src/plates/index.ts`, `plateFor`), with the file keyed by the plan id and the resolved style. Not exact here, so not claimed.
- R2 read-only inventory found 28 objects / 25.7 MB and only an incomplete-multipart-abort rule. Bucket versioning, object restoration, durability evidence and missing-art fallback remain UNVERIFIED.
- Live queue backlog/in-flight state, quiescence, duplicate handling across all work kinds, Hyperdrive switching and traffic behaviour remain UNVERIFIED (section 6).
- Live Worker route attachment remains UNVERIFIED: the checked-in config lists two routes, but the installed Wrangler read-only commands did not list deployed route attachments.
- A restore into a Worker: out of scope. It needs a separate Worker with isolated Hyperdrive and R2 bindings and no production routes or queue.
- The egress block: the operator's method, not tested here.
- The read-only cloud check on 17 December 2026 found `0041_reading_milestone` on both the drill branch and production, with `vector` available. This records the current level only; re-check before any section 6 step.
- Neon history retention is verified at 21,600 seconds (6 hours). The disposable branch's first successful query took 118.224 seconds from the create request; full restore, Worker recovery and traffic-switch time remain UNVERIFIED. With no independent snapshot, an incident discovered more than 6 hours after the damage cannot be restored from Neon history: that data is lost (UNVERIFIED alternatives: none).

### 8. Limits

- The rehearsal is evidence for the procedure only.
- The repository has no backup job, restore script or seed script. The seed and check files are the operator's, under `.data/`, and git ignores them.
- `npm run key-recall` compares a world with an answer key (`scripts/key-recall.ts`). It does not open or recover keys.
- `npm run spike:queue` posts to the deployed site by default. `--url` or `SPIKE_URL` override it (`scripts/spike-queue.ts`). It starts work on whichever site it reaches. It is not part of the drill, and must not point at a drill target.

### Appendix: drill code

`.data/drill/seed.ts` (step 5):

```ts
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createDb } from "@/src/db";
import { lockToLocalDatabase } from "@/src/db/local-only";
import { PLAN } from "@/fixtures/stories/settlement";
import { PUBLISHED } from "@/lib/published-looks";
import { ingestConfirmedBook } from "@/tests/rights-fixture";
import { shelvePlan } from "@/tests/shelf-fixture";
import { checkPush } from "@/src/library/schema";
import { pushEntries } from "@/src/library/store";
import { saveReaderKey } from "@/src/keys/store";
import { presetModels } from "@/src/llm/catalog";
import { applyEdits } from "@/src/world/edits";
import { markReady, setRating } from "@/src/world/ready";
import { PROTAGONIST, startFromTitle } from "@/src/story/pool";

// argv: <key file> <expected-value file> <author id> <reader A id>. DATABASE_URL comes from the drill wrapper.
const [keyFile, expectFile, author, readerA] = process.argv.slice(2);

const keyFrom = (file: string) => {
  const line = readFileSync(file, "utf8").split("\n").find((l) => l.startsWith("KEY_ENCRYPTION_KEY="));
  if (!line) throw new Error("no key line in the drill key file");
  return line.slice("KEY_ENCRYPTION_KEY=".length).trim();
};

const personalised = (title: string) => {
  const copy = JSON.parse(JSON.stringify(PLAN).split("Hester Dunn").join(PROTAGONIST).split("Hester").join(PROTAGONIST));
  return { ...copy, title, telling: { mode: "close", viewpoints: [{ name: "Agnes Pell", about: "A typewriter girl at a City shipping office." }], person: "third" } };
};

async function main() {
  lockToLocalDatabase();
  process.env.KEY_ENCRYPTION_KEY = keyFrom(keyFile);
  const value = readFileSync(expectFile, "utf8").trim();
  const db = createDb();
  try {
    const actor = "drill";
    const bookId = (await ingestConfirmedBook(db, { raw: readFileSync("fixtures/books/synthetic-small.txt", "utf8"), slug: "drill-book", rightsBasis: "public_domain_us" })).workId;
    const worldId = randomUUID();
    await db.insertInto("world").values({ id: worldId, name: "Drill world", owner_id: author, share_key: "drill-world-key".padEnd(22, "x") }).execute();
    await db.insertInto("world_source").values({ world_id: worldId, work_id: bookId, publication_order: 1, in_world_order: 1 }).execute();
    await db.updateTable("world").set({ visibility: "public" }).where("id", "=", worldId).execute();
    await applyEdits(db, worldId, [{ kind: "look.set", look: Object.values(PUBLISHED)[0], source: "published" }], actor);
    await setRating(db, worldId, "teens", actor);
    await markReady(db, worldId, actor);
    const planId = await shelvePlan(db, worldId, personalised("Tale of Drill"));
    const begun = await startFromTitle(db, planId, { printedFor: "Ada Lovelace" }, randomUUID(), Infinity, { readerId: readerA, keyOwner: null });
    const storyId = (begun as { storyId: string }).storyId;
    await saveReaderKey(db, readerA, { provider: "openai", apiKey: value, preset: "balanced", models: presetModels("openai", "balanced"), capUsd: null });
    const readAt = Date.now();
    const checked = checkPush(
      [
        { key: "eoo:edition:drill-tale", value: JSON.stringify({ storyId, title: "Tale of Drill", readAt }) },
        { key: "eoo:place:drill-tale", value: JSON.stringify({ storyId, at: "1.4", readAt }) },
      ],
      readAt,
    );
    if (!checked.ok) throw new Error(checked.error);
    const pushed = await pushEntries(db, readerA, checked.entries);
    if (!pushed.ok) throw new Error(pushed.error);
    writeFileSync(".data/drill/record.json", JSON.stringify({ storyId, readAt, key: "eoo:place:drill-tale", at: "1.4" }, null, 2));
    console.log("seeded: one world, one private edition, one saved key, one library position");
  } finally {
    await db.destroy();
  }
}

main().catch((error: unknown) => {
  console.log(`ERROR: ${error instanceof Error ? error.message : "seed failed"}`);
  process.exitCode = 1;
});
```

`.data/drill/check-key.ts` (step 9):

```ts
import { readFileSync } from "node:fs";
import { createDb } from "@/src/db";
import { lockToLocalDatabase } from "@/src/db/local-only";
import { openReaderKey } from "@/src/keys/store";

// argv: <key file> <expected-value file> <reader A id>. DATABASE_URL comes from the drill wrapper.
async function main() {
  const [keyFile, expectFile, readerId] = process.argv.slice(2);
  lockToLocalDatabase();
  const line = readFileSync(keyFile, "utf8").split("\n").find((l) => l.startsWith("KEY_ENCRYPTION_KEY="));
  if (!line) throw new Error("no key line in the drill key file");
  process.env.KEY_ENCRYPTION_KEY = line.slice("KEY_ENCRYPTION_KEY=".length).trim();
  const expected = readFileSync(expectFile, "utf8").trim();
  const db = createDb();
  try {
    const opened = await openReaderKey(db, readerId);
    const pass = opened !== null && opened.apiKey === expected;
    console.log(pass ? "PASS" : "FAIL");
    process.exitCode = pass ? 0 : 1;
  } finally {
    await db.destroy();
  }
}

main().catch((error: unknown) => {
  console.log(`ERROR: ${error instanceof Error ? error.message : "check failed"}`);
  process.exitCode = 1;
});
```

## Secrets

| Secret | Where it comes from | Rotate |
| --- | --- | --- |
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` | your shell when you run `cloud:secrets` | `npx wrangler secret put NAME` |
| `BETTER_AUTH_SECRET` | `deploy.env` | edit `deploy.env`, then `npx wrangler secret put BETTER_AUTH_SECRET`. Everyone is signed out. |
| `WORK_SECRET` | `deploy.env` | same; the queue consumer and `/internal/work` share it, so change it in one step |
| `KEY_ENCRYPTION_KEY` | `deploy.env` | **don't**: it opens every saved reader key (see "The master key" below) |

`CLOUD_DATABASE_URL` is not a Worker secret: it is stored in the Hyperdrive config. To change it, update that config by its id (`npx wrangler hyperdrive update <config id> --connection-string <original>`; live, see section 6 of the recovery drill).

## Accounts

Migrations 0012 to 0018 (accounts, ownership, reader store, roles) are the account tables. Any later migration follows Deploy step 1, which is the same command:

```
bash -c 'source scripts/cloud/env.sh && DATABASE_URL="$CLOUD_DATABASE_URL" npm run db:migrate'
```

The same pattern runs any script against the cloud database: `scripts/cloud/env.sh` loads `CLOUD_DATABASE_URL` from `deploy.env` into the shell without printing it, and `DATABASE_URL` is what the scripts read. Only the cloud's own tools take that pattern: `db:migrate`, `auth:user`, `auth:grant`, `auth:password`, `cloud:copy`, `spike:report`, the reports `report:reading`, `report:cost` and `report:style` (all read-only), `prune:milestones` (destructive: it needs `--confirm-host` for any explicit `DATABASE_URL`), `restate-shelf-leads` (a deliberate operator tool for shelf lead text; dry run by default, writes only with `--confirm-host <host:port/database>`), and `backfill-tags` (a spend-limited operator tool; dry run by default, `--run` writes only with the exact `--confirm-host <host:port/database>`, and it loads no cloud credentials itself), and `dress-shelf` (writes the front page's lines, bindings and pictures for listed titles that have none, see below; dry run by default, `--apply` and `--rollback` write only with the exact `--confirm-host <host:port/database>`). Every other script that opens a database (`npm run eval`, `eval:clean`, `botrun`, `bot-run`, `optimize`, `villain`, `material`, `stress`, `bench`, `spike:llm`, `ingest`, `shelve`, `plan-pool`, `play`, `record-agent` and the rest) checks its database first and refuses a `DATABASE_URL` that is not on this machine, that equals `CLOUD_DATABASE_URL` (a tunnel to it written `localhost:5433` there is the same as `127.0.0.1:5433`, `[::1]:5433` or `0.0.0.0:5433` here, and any endpoint on this machine with the port and database of a cloud URL that is itself on this machine is taken for it), or that the driver would send elsewhere than it reads (a host given twice, a list of hosts, a `service`, a `hostaddr`, `PGHOST`, `PGHOSTADDR` or `PGSERVICE` in the environment; `src/db/local-only.ts`), so a shell that sourced `scripts/cloud/env.sh` cannot point them at the cloud.

**Dressing the live shelf.** Titles written before the front page had opening lines, stamped bindings and pictures of their opening get them from `scripts/dress-shelf.ts`, once the code that reads them is deployed (older code cannot read the bindings: roll these back before rolling the code back past `fca959ea`). It is paid: about $0.005 a title for lines, $0.04 a world for a binding, $0.016 a picture. In order:

```bash
source scripts/cloud/env.sh && export DATABASE_URL="$CLOUD_DATABASE_URL" SPEND_SITE=cloudflare STORY_MONTHLY_USD=20
npx tsx scripts/dress-shelf.ts                                                      # what is missing, and the target's name
npx tsx scripts/dress-shelf.ts --apply --confirm-host <target> --record <new file>  # writes; draws into .data/live-plates
PLATES_DIR=.data/live-plates npm run cloud:plates -- --keep <new folder>            # saves the pictures it replaces, then uploads
```

To take it back: `npx tsx scripts/dress-shelf.ts --rollback <record> --confirm-host <target>`, and `PLATES_DIR=<that folder> npm run cloud:plates` for the pictures.

- **Make the owner the superadmin.** Sign up on the site first, then:
  `bash -c 'source scripts/cloud/env.sh && DATABASE_URL="$CLOUD_DATABASE_URL" npm run auth:grant -- you@example.com superadmin'`
  The superadmin also takes every world, book and story nobody owns, and is the only role that is ever made by script alone. Other actions: `revoke-superadmin`, `author`, `revoke-author`, `site-keys`, `revoke-site-keys`.
- **Roles and invitations.** Everyone who signs up is a reader and never sees the author side. The superadmin invites authors at `/admin` (an address in, a one-use link out, good for 7 days; nothing is emailed, so send it yourself), can promote an existing reader there, make an author a reader again, and allow one author at a time to build on the site's keys (the author's own key is the default). Migration 0018 renames the roles (`user` → `reader`, `admin` → `superadmin`) and adds `author_invite`; it is not backward compatible (the Worker before it reads `admin` and writes `user`; after it, `superadmin` and `reader`), so do the cutover in this order to keep the gap to seconds: `npx opennextjs-cloudflare build`, then `npm run db:migrate` against the cloud database, then `npx opennextjs-cloudflare deploy`. Rolling the Worker back past it needs the migration undone by hand (the old role values and check).
- **Reset a forgotten password.** There is no email reset yet:
  `bash -c 'source scripts/cloud/env.sh && DATABASE_URL="$CLOUD_DATABASE_URL" npm run auth:password -- --email reader@example.com'`
  It asks for the new password at a hidden prompt (or reads `AUTH_PASSWORD`) and ends that account's sessions.
- Google sign-in is off until `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set (secrets, via `npx wrangler secret put`).

## Search engines: sample stories (PUBLIC_DISCOVERY)

Off by default, and nothing is listed while it is off. With `PUBLIC_DISCOVERY=on` (a Worker var, read per request, so the switch needs no rebuild), search engines may list the sample stories that each world's author has chosen to share on the Ready page: at most three a world and twelve in all. `/robots.txt` then allows only the front page and those titles' back covers, `/sitemap.xml` lists the same addresses, the front page's "Start with these stories" group shows the first three, and a title page is indexed only while it is listed. With the switch off, robots disallows everything, the sitemap is empty, and the title pages emit nothing new.

To turn it on (the owner's decision: a config change in `wrangler.jsonc` and a deploy):

1. Set `"PUBLIC_DISCOVERY": "on"` in the vars of `wrangler.jsonc`, and deploy as in "Deploy" above. The Ready page shows the "Search engines" choice only while the switch is on, and nothing is listed until an author makes it, so this step alone lists the front page and nothing else.
2. Authors choose it per world on their Ready page ("Search engines"). Nothing is listed for a world until its author does.
3. Check the live site while signed out: `/robots.txt` allows only `/` and the listed back covers; `/sitemap.xml` lists the same addresses; each listed back cover answers without a sign-in redirect.

To turn it off, set it to `"off"` (or remove it) and deploy: robots disallows everything at once, though search engines may keep copies for a while. Nothing here tracks visitors; see "Reports" in `docs/MEASUREMENT.md` for where organic visits are read.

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

**What the spike is.** The work kind `spike.wallclock` (`src/spike/wallclock.ts`) waits for the minutes it was asked for (15 at most), in steps of 30 seconds, and writes one row to `queue_spike_beat` (migration 0032) at the start and after every step; the last row says `done`. It calls no model and does nothing else. It is started only by `POST /internal/spike`, which answers 404 to everyone but whoever holds `WORK_SECRET` (the script below) or the signed-in superadmin; a reader or an author is refused. It takes one of the queue's consumer slots (`max_concurrency` 6 in `wrangler.jsonc`) while it runs, so start it when nobody is writing a story.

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

## Work recovery (AR-A7)

A recovery tick runs every 30 minutes (`*/30 * * * *` in `wrangler.jsonc`; `scheduled()` in `cloudflare/worker.ts`; `src/work/reconcile.ts`). It finds the work that durable state still owes and nothing is running, and sends it to `ifstori-work` with no browser open. A piece is sent only when the request path's own gate allows it: the world is open to others, no run holds a claim or a lease, the author may pay (their access and budget), and a build is not paused, stopped or done. A requested title's budget holds only its retry: a first run is sent whatever the budget says and is refused with the budget's reason, as on the request path. The cadence is the backoff: a piece not picked up is sent again on the next tick.

- **Recovered:** story chapters (`write`, stories with a story operation in the last 24 hours), requested titles (`ask`), author candidates (`author`, stalled ones) and book builds (`build`, queued, or running with a lapsed lease). Each kind is read oldest first, 50 rows at a time, up to 500 rows a tick; rows that cannot be sent (a closed world, a failed request) are passed over, so they do not hold back the rest. At most 20 pieces of each kind per tick; a backlog drains over several ticks.
- **Not recovered:** refill, plates, frontispiece and headpieces (best effort, as before). A story, requested title or candidate in an owner-only (`private`) world is recovered only when someone visits its page, which sends the work again. Stories, requested titles and candidates begun more than 24 hours ago wait for a visit too. Book builds are not gated by world visibility and have no time window; they stop at their error count.
- **Terminal records:** a requested title that has used its 2 tries is sent once more, whatever the budget says, and failed (`ask_failed_at`, with its reason). An author candidate that has used its 2 planning tries is failed. A build with 3 errors in a row (a thrown run, or a run cut off without a word) is `failed`. A run cut off without a word counts only if it paid for no new unit: no successful call for a stage and unit, made in that stage's own run, that an earlier run of the build had not already made. A run that paid for a new unit starts the count again; a rerun that repays the same units still counts, so the build ends. A chapter that fails writes its own error, which stops recovery for it. A chapter whose writer keeps dying is taken over at most three times in 24 hours (`claim` in `src/story/telling/write.ts`, `MAX_RETRIES_PER_DAY`); the next expired claim sets its error, "The writer stopped before the chapter was finished.", and the tick stops sending it. This bound counts a writer that dies holding its lease. A consumer cut off before the claim holds no lease and is not counted: no model call has been made, its budget hold lasts up to 30 minutes, and it is sent again each tick until the 24 hours pass. Read from the code; not run live.
- **Retention is unchanged:** the weekly privacy cleanup keeps `0 7 * * mon` and runs only on that cron. An unknown cron does nothing.
- **Config:** the tick runs inside OpenNext's request context so the Worker's vars and secrets (`STORY_MONTHLY_USD`, `SPEND_SITE`, `SITE_USER_DAILY_USD`, `KEY_ENCRYPTION_KEY`) are in `process.env`. Without that, the monthly budget would read as unset.

**Provisioning.** Nothing new is needed for the tick: deploying the Worker registers the cron. `KEY_ENCRYPTION_KEY` must be a Worker secret, as it already is after `npm run cloud:secrets`: `buildIsRunnable` opens a saved reader key to find the payer, so a key-paid build without it counts as unrunnable and waits for a visit.

**Dead-letter queue: not provisioned, and not referenced in `wrangler.jsonc`.** Until it exists, a message that fails its second delivery is dropped by the platform. To add one, the operator runs `npx wrangler queues create ifstori-work-dlq`, then adds `"dead_letter_queue": "ifstori-work-dlq"` to the consumer in `wrangler.jsonc` and deploys. Add the reference only after the queue exists. The redrive command depends on the installed Wrangler: check `npx wrangler queues --help` (UNVERIFIED here).

**Operator steps.** Read only, against `$CLOUD_DATABASE_URL` (the pattern in "Accounts"; these queries select identifiers and states only):

- Owed builds: `select id, status, lease_until, report->>'consecutiveErrors' from build_job where status in ('queued','running') order by created_at;`
- Failed builds: `select id, error, finished_at from build_job where status = 'failed';`
- Failed requested titles and candidates: `select id, ask_failed_at from story_plan_pool where ask_failed_at is not null;` and `select id, state, problems from author_story where state = 'failed';`

Before any redrive or manual retry, read the message's kind and id, then check its row above. A row already `done` or `failed` needs no redrive. Prefer the page's own retry for a reader or author over editing rows. The identity queries above name one row for a redrive; the signals in the next section print no ids.

## Operating signals (AR-E4)

These show the work, cost and privacy paths from existing tables and logs. Nothing here alerts or changes an account. Run each query read-only against `$CLOUD_DATABASE_URL`, inside `begin read only;` and `rollback;`, as in "Checking the month's spend". Outputs are counts, ages in minutes or days, and fixed labels. No query selects a prompt, a response, a reader or key identifier, a world, story or job id, or error text. Keep it that way: group by a fixed label, never by an id. `n` counts rows; `null` means there is no row.

Paused, idle and abandoned are different states:

- **Paused**: a build with `status = 'paused'` (budget or access). It resumes when the hold clears; the next tick sends it, or a visit does. Budget holds on story, requested-title and candidate work leave no row. They show as owed work the tick did not send.
- **Idle**: a candidate older than 24 hours, or in a private world. The tick skips it on purpose; a visit to its page sends it again.
- **Abandoned**: a build `failed` or `stopped`; `ask_failed_at` set; an author candidate `failed`; a chapter with `error` set (a writer's stop, a check's hold, or an unavailable check); a ready email `failed` or `attempting` (never resent). The tick never sends these again. A reader or author retries from the page.

| Signal | Owner | Trigger | Allowed diagnostic | Response | Evidence of recovery |
| --- | --- | --- | --- | --- | --- |
| Oldest owed work | Operator | `oldest_min` over 60 for a kind, and no `work recovery` line sent that kind in the same 60 minutes | `owed-work`; the `work recovery {…}` counts | Wait if the budget or access holds it (see spend reconciliation). If no `work recovery` line appears for 60 minutes, check the cron in `wrangler.jsonc` and the deploy | `oldest_min` under 60 on a later tick, and the tick sends that kind |
| Expired claims | Operator | `expired_min` over 30 (three ticks) | `expired-claims` | Nothing by hand. The tick sends build, author and chapter work again after expiry, and a budget hold clears on its own. If it stays with no sends, see oldest owed work | `n` back to 0, or the row has moved to a terminal state |
| Retry exhaustion | Operator reports; reader or author acts | `last_24h` above 0 | `abandoned`; the `work recovery skipped a <kind>` and `story work <key> failed` lines, copying no ids | Do not redrive by hand. The reader or author retries from the page. A bug goes to the lead | A new request or build from the page; the terminal row stays as it is |
| Mandatory checks unavailable | Operator; owner for any change to holds | `check-unavailable` higher than at the last reading (chapter errors store no time), or `idle_held` above 0 for 30 minutes | `check-unavailable`; `held-chapters`. The output check writes no log line when it cannot run. `could not be made` covers only the ledger and consistency checks, which leave no row | An errored chapter is never resent by the tick. Check provider status and the budget; the reader's retry from the page runs the check again (capped). An idle held chapter is taken over at a later tick, and after three takeovers in 24 hours the next expiry errors it. Do not clear an error or release a chapter by hand | `check-unavailable` falls after a reader's retry, and the chapter reaches `gate` `released` with `complete` true |
| Privacy cleanup | Owner (cron); lead (code) | `overdue_rows` above 0 | `privacy-cleanup`; the `privacy retention {…}` line (success) or `privacy retention failed` | There is no manual trigger. Check that `0 7 * * mon` is in `wrangler.jsonc` and deployed, read the last `privacy retention failed` line, and give the cause to the lead. The next Monday run retries | `overdue_rows` 0 and a `privacy retention {…}` line after the next run |
| Unpriced calls | Lead | `unpriced_24h` above 0 | `unpriced-calls`; the `report:cost` ledger line `N priced; U unpriced` | A new call with no cost is a recording regression: find the failing call in the logs. Do not infer a cost. Old failed calls that kept output stay NULL by design (migration 0044) | `unpriced_24h` 0 over the next 24 hours |
| Spend reconciliation | Owner; lead for a mismatch | `site_counted_usd + site_held_usd` at or above `STORY_MONTHLY_USD` (20): site-paid work pauses by design. Or `all_known_usd` differs from `report:cost`'s known spend for the same month, or its `reconciliation difference` is not `$0.000000` | `spend-reconciliation`; `report:cost` | A pause is expected; the budget is the owner's decision. A mismatch goes to the lead | The next month's counter starts at zero; the report prints `$0.000000` |
| Rejected world snapshots | Lead (E1 owns `src/world/snapshot.ts`) | `unsupported_format` or `invalid_shape` above 0, or a log line `invalid world snapshot` or `unsupported world snapshot format` | `snapshot-shape`; those two phrases in the logs, copying no ids | Do not rebuild from the live world and do not edit `world_snapshot` rows. Story work logs the error and drops it, so the reader sees no error. Hold the edition until E1's rule is in place | `snapshot-shape` 0 after E1, and no new log line |

Log lines to search (copy the phrase, never the ids on the line): `work recovery {…}` (sends per kind per tick), `work recovery failed`, `work recovery skipped a <kind>`, `privacy retention {…}`, `privacy retention failed`, `story work <key> failed`, `could not be made` (ledger and consistency checks only), `invalid world snapshot`, `unsupported world snapshot format`.

Gaps, forwarded and not closed here:

- Cleanup has no durable record. Its last success and failure exist only in Worker logs (E2). A record needs a migration: lead.
- A ledger or consistency check that cannot run leaves no row (D05); only its log line shows it: lead. A recheck after a repair that cannot be made is held with a finding's message from the first reading, so `check-unavailable` does not count it: lead.
- A rejected snapshot on replay leaves no record, because the reader drops the error. `snapshot-shape` checks shape only, not values (E1).
- R2 inventory and restore readiness have no database signal. Check them in the cloud drill (E6). UNVERIFIED.
- Chapter errors store no time, so their `last_24h` is blank.
- The per-stage unpriced detail exists only in `scripts/report-cost.ts` (D3, G2). The ledger line `N priced; U unpriced` comes from `report:cost`.
- A `missing` count on the wait lines means pages seen without a wait (D3). `report:reading` prints it.

**Queries.** Each block is one statement and its first line is its label. `tests/operating-signals.test.ts` runs them on synthetic healthy and failed rows.

```sql
-- owed-work: the oldest candidate per kind before the tick's own checks (budget, access, claim). oldest_min is in minutes. A running build with no lease counts: recovery treats it as lapsed.
select 'build' as kind, count(*) as n, round(extract(epoch from now() - min(created_at)) / 60) as oldest_min
from build_job
where status = 'queued' or (status = 'running' and (lease_until is null or lease_until < now()))
union all
select 'ask', count(*), round(extract(epoch from now() - min(created_at)) / 60)
from story_plan_pool
where begin_key like 'ask/%' and ask_failed_at is null and created_at > now() - interval '24 hours'
union all
select 'author', count(*), round(extract(epoch from now() - min(a.created_at)) / 60)
from author_story a
join world w on w.id = a.world_id
where a.state in ('planning', 'writing') and a.created_at > now() - interval '24 hours'
  and w.visibility <> 'private' and w.removed_at is null
  and (a.claimed_until is null or a.claimed_until < now())
union all
select 'chapter', count(*), round(extract(epoch from now() - min(c.created_at)) / 60)
from story_chapter c
where c.complete = false and c.error is null and (c.lease_until is null or c.lease_until < now())
  and exists (select 1 from story_operation o where o.story_id = c.story_id and o.created_at > now() - interval '24 hours');
```

```sql
-- expired-claims: claims whose holder stopped. expired_min is how long ago the oldest one expired; a live holder keeps extending its claim.
select 'chapter' as kind, count(*) as n, round(extract(epoch from now() - min(lease_until)) / 60) as expired_min
from story_chapter
where complete = false and error is null and lease_until < now()
union all
select 'author', count(*), round(extract(epoch from now() - min(claimed_until)) / 60)
from author_story
where state in ('planning', 'writing') and claimed_until < now()
union all
select 'build', count(*), round(extract(epoch from now() - min(lease_until)) / 60)
from build_job
where status = 'running' and lease_until < now()
union all
select 'budget hold', count(*), round(extract(epoch from now() - min(expires_at)) / 60)
from spend_reservation
where expires_at < now();
```

```sql
-- abandoned: terminal states the tick never resends. last_24h counts rows that became terminal in the last day. Chapter errors store no time.
select 'build failed' as item, count(*) as n, count(*) filter (where finished_at > now() - interval '24 hours') as last_24h
from build_job where status = 'failed'
union all
select 'build stopped by author', count(*), count(*) filter (where finished_at > now() - interval '24 hours')
from build_job where status = 'stopped'
union all
select 'requested title, tries used', count(*), count(*) filter (where ask_failed_at > now() - interval '24 hours')
from story_plan_pool where ask_failed_at is not null
union all
select 'author candidate failed', count(*), count(*) filter (where updated_at > now() - interval '24 hours')
from author_story where state = 'failed'
union all
select 'chapter with error', count(*), null
from story_chapter where error is not null
union all
select 'ready email failed or attempting', count(*), null
from story_plan_pool where ready_notice in ('failed', 'attempting');
```

```sql
-- paused-and-idle: paused resumes when its hold clears; idle waits for a visit because the tick skips it. oldest_min is the age of the oldest row.
select 'paused: build (budget or access hold)' as item, count(*) as n, round(extract(epoch from now() - min(created_at)) / 60) as oldest_min
from build_job where status = 'paused'
union all
select 'idle: candidate over 24 h old', count(*), round(extract(epoch from now() - min(created_at)) / 60)
from author_story where state in ('planning', 'writing') and created_at <= now() - interval '24 hours'
union all
select 'idle: candidate in a private world', count(*), round(extract(epoch from now() - min(a.created_at)) / 60)
from author_story a
join world w on w.id = a.world_id
where a.state in ('planning', 'writing') and w.visibility = 'private';
```

```sql
-- held-chapters: chapters a check has held and not yet released or failed. idle_held has no live writer. oldest_min is the age of the chapter.
select count(*) as n,
       count(*) filter (where lease_until is null or lease_until < now()) as idle_held,
       round(extract(epoch from now() - min(created_at)) / 60) as oldest_min
from story_chapter
where gate = 'held' and complete = false and error is null;
```

```sql
-- check-unavailable: chapters whose output check could not be made. Each is held with this fixed message, which a held template opening gets too (write.ts). Chapter errors store no time, so compare n with the last reading.
select count(*) as n
from story_chapter
where error = 'This chapter could not be checked, so it was held back.';
```

```sql
-- privacy-cleanup: text and milestones past the 90-day retention. The weekly run leaves none older than 97 days, so overdue_rows above 0 means a missed or failed run.
-- cost_rows_text_removed counts cost rows whose text is gone (request empty, raw output and parsed null, as retention.ts leaves them): the cost is kept. oldest_days is the oldest row still holding text, of any age.
select 'model_call text' as item,
       count(*) filter (where created_at < now() - interval '90 days' and (request <> '{}'::jsonb or raw_output is not null or parsed is not null)) as due_rows,
       count(*) filter (where created_at < now() - interval '97 days' and (request <> '{}'::jsonb or raw_output is not null or parsed is not null)) as overdue_rows,
       round(extract(epoch from now() - min(created_at) filter (where request <> '{}'::jsonb or raw_output is not null or parsed is not null)) / 86400) as oldest_days,
       count(*) filter (where created_at < now() - interval '90 days' and request = '{}'::jsonb and raw_output is null and parsed is null and cost_usd is not null) as cost_rows_text_removed
from model_call
union all
select 'reading milestone',
       count(*) filter (where created_at < now() - interval '90 days'),
       count(*) filter (where created_at < now() - interval '97 days'),
       round(extract(epoch from now() - min(created_at)) / 86400),
       null
from reading_milestone;
```

```sql
-- unpriced-calls: calls with no recorded cost. Every new call records one, so unpriced_24h above 0 is a regression. Old failed calls that kept output stay NULL on purpose (migration 0044).
select count(*) filter (where cost_usd is null and created_at > now() - interval '24 hours') as unpriced_24h,
       count(*) filter (where cost_usd is null and created_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc') as unpriced_this_month,
       count(*) filter (where cost_usd is null) as unpriced_all_time
from model_call;
```

```sql
-- spend-reconciliation: this UTC month. site_counted_usd is what the cap counts: each unpriced site call counts $0.20. site_held_usd is the holds still counting.
-- Compare site_counted_usd + site_held_usd with STORY_MONTHLY_USD, and all_known_usd with report:cost's known spend for the same month.
select coalesce(sum(cost_usd), 0) as all_known_usd,
       count(*) filter (where cost_usd is null) as all_unpriced,
       coalesce(sum(cost_usd) filter (where key_owner is null and site = 'cloudflare'), 0)
         + 0.20 * count(*) filter (where cost_usd is null and key_owner is null and site = 'cloudflare') as site_counted_usd,
       (select coalesce(sum(usd), 0) from spend_reservation where site = 'cloudflare' and expires_at > now())
         + (select coalesce(sum(usd), 0) from world_index_reservation where site = 'cloudflare') as site_held_usd
from model_call
where created_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc';
```

```sql
-- snapshot-shape: stored world snapshots the reader would reject, judged on shape only. The reader also checks the state and mentions values, which SQL cannot.
select count(*) as n,
       count(*) filter (where case when jsonb_typeof(state) = 'object' and state ? 'format'
                                   then not (jsonb_typeof(state -> 'format') = 'number' and state ->> 'format' = '1')
                                   else false end) as unsupported_format,
       count(*) filter (where case when jsonb_typeof(state) <> 'object' then true
                                   else not (state ? 'state' and state ? 'mentions')
                                        or jsonb_typeof(state -> 'state') <> 'object'
                                        or jsonb_typeof(state -> 'mentions') <> 'object'
                                        or state - 'format' - 'state' - 'mentions' <> '{}'::jsonb end) as invalid_shape
from world_snapshot;
```

## Known limits (from review, not fixed)

- Paid story work on the site's keys is held to `STORY_MONTHLY_USD` by recorded spend plus reservations in the database (`spend_reservation`, taken under an advisory lock), so up to six queue consumers (`max_concurrency` 6 in `wrangler.jsonc`) cannot both pass the check. A reservation that is never released (a crashed Worker, or a release that failed) is not cleaned up by anyone: it stops counting 30 minutes after it was made, and until then it holds its share of the month back. A row with no recorded cost counts $0.20 against the month. Only older rows can lack one, such as failed calls that kept output text (migration 0044 priced the rest); every new call records a cost.
- A book's build is one queue delivery, and a queue consumer is cut off after 15 minutes. The runner's lease then lapses after a minute, and the recovery tick (see "Work recovery") re-queues the build within thirty minutes, so nobody has to open the page. A build still held by a runner whose lease has not lapsed is not run twice, but a runner cut off in the middle of a stage can finish that stage's write after another has taken over. Both are the lease design's, noted in review of the invitation work, not fixed. A short book (under about 30,000 words) finishes in one delivery.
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
| `MEMORY_ART_LIVE` | not set (off) | Draws a private picture of each selected, eligible, non-final chapter, on the site's key, under its own $1 cap. Every shipped look names the default style, which lists the kind, so once authors can select chapters, any world's authors can opt in. Only `1` turns it on; read `docs/rx/chapter-illustrations.md` first |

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

The counter sums `model_call.cost_usd` where `key_owner` is null (the site's key paid), `site` is `SPEND_SITE`, and the call was made in the current UTC month. Only rows written by the deployed Worker carry `site`. The calls copied from local by `cloud:copy` have `site` null, so they are not counted, and nothing was deleted. A read-only query of the live database on 17 December found $7.83 across 1,486 calls with `site` null dated 8–9 December (UTC). The local database, read the same day, holds 1,724 `site`-null calls dated 8–9 December (UTC) totalling $8.66, so the copied total is not reproduced here, and an earlier figure of about $5.32 matches neither. The month therefore starts at $0 on deploy, and resets at 00:00 UTC on the first of each month.

The cover cap `PLATE_CAP_USD` ($2) follows the same rule: it counts site-paid cover rows (`key_owner` null, stage `plate`) with `site` equal to `SPEND_SITE`, so the copied local rows do not count against it on the Worker. It is not windowed by month.

### Reservations

Site-paid work reserves what its calls may cost, in `spend_reservation` before it starts (a measured call at four times its live-site average, else at its worst case: `src/story/service.ts`), under an advisory lock shared by every Worker and queue consumer, so `max_concurrency` (6 in `wrangler.jsonc`) does not change that. Work starts only if `spent this month + held + this reservation` is no more than `STORY_MONTHLY_USD`. *Spent* is the recorded cost of this site's calls this UTC month, and a row with no cost counts $0.20. *Held* is every reservation still counting, plus the world index's holds. A reservation is released when its work ends, after its calls are recorded. If the release fails, it is left alone and expires: a reservation counts only for 30 minutes (`RESERVATION_MINUTES` in `src/llm/spend.ts`), and expired rows are deleted the next time one is made. Work that does not fit is paused, not failed: a reader is told that writing on the site's keys is paused for now (`src/story/service.ts`).

The cap was raised from $20 to $40 for the beta on 18 December (commit `68497d1`), when chapter reservations held at their worst case had paused three of the five pilot readers. Measured calls then began to reserve four times their live average (commit `0dbd278`), and the cap went back to $20 (commit `83473b1`).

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

Rows with no recorded cost count $0.20 each against the limit and are not in this sum (see Known limits), so the limit can trip slightly before this number reaches the cap.

The superadmin sees the same month at `/admin/spend`, linked from `/admin`. It has period filters (today, last 7 days, this month, last month) and payer filters (everyone, the site's keys, readers' own keys), totals, a cap panel (cap, spent, held and room left, this month only), and tables by day, utility, model, reader and payer. It adds up only the columns it needs, never a prompt, a response or story text, but its reader table shows names and emails. Totals count a call with no price as nothing; the cap panel counts it at its worst case, as the cap does. "No price recorded" should read 0.
