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
5. `export OPENAI_API_KEY=… ANTHROPIC_API_KEY=…`, then `npm run cloud:secrets` sets all five secrets (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `BETTER_AUTH_SECRET`, `WORK_SECRET`, `KEY_ENCRYPTION_KEY`). Values are never printed.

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

The latest migrations are `0039_rights_confirmation.sql` and `0040_world_source_embedding.sql`, and `0041_reading_milestone.sql` is in the repository too. The roadmap work has not applied 0041 to the cloud database (operator to confirm). Migrations 0004 and 0031 are not in the repository (0031 was never used). Migration 0039 closes no existing public world, and its rollout list (`db/rollout/0039-close-unconfirmed-worlds.sql`) is read-only; the migrator does not run it. The cloud database's migration level is not recorded here; step 1 reports it. Apply 0040 before deploying code that reads its indexing reservation table.

## Rolling back

- `npx wrangler deployments list` shows recent versions; `npx wrangler rollback` returns to the previous one (or name a version id).
- The database is **not** rolled back, and migrations are forward-only. A rollback to code older than the schema works only if the migration was additive.
- Migrations are forward-only. The cloud migrate step is step 1 under Deploy. `cloud:copy` also migrates the target, but it wipes the target's data first, so never run it on the live database.
- Restoring data is a different job: see [Recovery drill (O2)](#recovery-drill-o2).

## Recovery drill (O2)

This is a runbook for the operator. The live drill has not been run. Section 3 is a local rehearsal on the local Compose Postgres. It is evidence for the procedure only: it does not prove the provider's restore window, restore speed or escrow custody. Anything that depends on provider behaviour git cannot show is marked **UNVERIFIED: operator to confirm with the provider**.

**`npm run cloud:copy` is never a restore rehearsal.** It wipes its target and loads the local database into it, so it cannot show that a backup restores. Never run it on the live database (see "Rolling back" and "Known limits").

### 1. Inventory

Record a custodian and a recovery method for each row, never a value. No key, password, connection string, restore-target address or restore-point URL goes in this section or in the sign-off record.

**Escrow** means the operator's copy of `~/.config/ifstori/deploy.env`, kept somewhere that survives this machine. DEPLOY.md says that file is the only record of the master key.

| Asset | Where it lives (as far as git shows) | Custodian | Recovery method | Last verified |
| --- | --- | --- | --- | --- |
| Source code | GitHub `origin` and each local checkout (DEPLOY.md, "What this is"). No deploy workflow. |  | Clone from `origin`; `npm run deploy` builds and uploads |  |
| Cloudflare and Neon logins | DEPLOY.md, "First-time setup" (`npx wrangler login`, `npx neonctl@latest login`) |  | UNVERIFIED: operator to confirm with the provider how account access is recovered |  |
| Neon database: branch `production`, database `neondb`, including accounts and sessions (`auth_*` tables) | Named in DEPLOY.md, "What this is". Schema in `db/migrations/`. |  | UNVERIFIED: operator to confirm with the provider the restore window, and whether point-in-time or branch restore is available |  |
| Independent snapshot of the database | None in git. `scripts/cloud-copy.ts` loads the local database into the cloud; it is not a backup of the cloud. |  | Operator to state whether any dump exists outside git. UNVERIFIED: operator to confirm with the provider. A snapshot can sit outside the provider's history window and still be usable. |  |
| R2 bucket `ifstori-plates`: drawn pictures (places and the other kinds, such as headpieces and frontispieces), each with its rating record | `wrangler.jsonc` (binding `PLATES`); key format in the header of `scripts/cloud-plates.ts`. Local copy: `.data/plates` (git-ignored). |  | `npm run cloud:plates` uploads from a directory, and only to `ifstori-plates` (section 3, step 10). UNVERIFIED: operator to confirm with the provider whether bucket versioning is on. R2 restore stays UNVERIFIED. |  |
| Shipped covers and place pictures | Tracked in git: `public/covers/` and `public/plates/` |  | Redeploy from the checkout (`npm run deploy`) |  |
| Master images behind the shipped pictures | `.gitignore` (`/.impeccable/assets/`): never committed |  | Operator's machine only, as far as git shows |  |
| Deployment configuration | `wrangler.jsonc`: routes, bindings, queue, vars and the Hyperdrive id |  | `npm run cloud:setup` recreates what is missing and rewrites the Hyperdrive id in `wrangler.jsonc`: review that diff |  |
| Hyperdrive config `ifstori-db` (holds the database connection string) | `scripts/cloud/setup.sh`; DEPLOY.md, "Secrets" |  | `npm run cloud:setup` creates it if missing (needs `CLOUD_DATABASE_URL`). Changing it is live: section 6 only |  |
| Queue `ifstori-work` (producer binding `WORK`; consumer in the Worker) | `wrangler.jsonc` (`queues`); sends in `src/work/index.ts`; consumer in `cloudflare/worker.ts` |  | Recreated by `npm run cloud:setup`. Pause, drain and purge are live: section 6 only. UNVERIFIED: operator to confirm with the provider how each behaves |  |
| `KEY_ENCRYPTION_KEY` | `deploy.env`; sent to the Worker by `scripts/cloud/secrets.sh` |  | Escrow. Changing it makes every saved reader key unreadable (DEPLOY.md, "The master key") |  |
| `BETTER_AUTH_SECRET` | `deploy.env`; sent by `scripts/cloud/secrets.sh` |  | Escrow. Changing it signs everyone out (DEPLOY.md, "Secrets") |  |
| `WORK_SECRET` | `deploy.env`; shared by the queue consumer and `/internal/work` |  | Escrow. Change it in one step, because the consumer and `/internal/work` share it (DEPLOY.md, "Secrets") |  |
| `CLOUD_DATABASE_URL` | `deploy.env`; also in the Hyperdrive config |  | Escrow. UNVERIFIED: operator to confirm with the provider whether the connection string can be shown again |  |
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` | Not in git. Exported in the operator's shell when `npm run cloud:secrets` runs. |  | Provider account. UNVERIFIED: operator to confirm with the provider whether an existing key can be recovered or only issued again |  |
| Google sign-in secrets (only if set) | DEPLOY.md, "Accounts" |  | Operator's record |  |

Before a drill, check the escrow copy:

- List the names only: `grep -o '^[A-Z_]*=' "$DRILL_KEY_FILE"` (or the copy's path). A copy of `deploy.env` must hold `KEY_ENCRYPTION_KEY`, `BETTER_AUTH_SECRET` and `WORK_SECRET`.
- Do not source `scripts/cloud/env.sh` against a copy you have not checked. It appends any missing one of those three secrets to the file it reads, and it sets that file to mode 600. A new `KEY_ENCRYPTION_KEY` makes every saved key unreadable (DEPLOY.md, "The master key").
- On a new machine, the first source creates `~/.config/ifstori/deploy.env` and generates all three. Put the copy in place, or set `CLOUD_ENV_FILE` to it, before the first source.
- A variable already exported in the shell wins over the file. Use a clean shell.
- For the generated 32-byte key line that `scripts/cloud/env.sh` loads, bash `read` with `IFS='='` drops the final `=`, so the loaded value has 43 characters, not 44 (observed here). Other reads may keep it. The app decodes both forms to the same 32 bytes. Read the key from the file line, as section 3, step 9 does, and not from a sourced environment.

### 2. Targets

Agree these before the drill. A restore point older than the restore window in the inventory cannot meet the targets, whatever is written here.

| Target | Value | Agreed by | Date |
| --- | --- | --- | --- |
| Maximum acceptable data loss (RPO) |  |  |  |
| Recovery time (RTO) |  |  |  |

### 3. Local rehearsal

This runs on the local Compose Postgres only, with two scratch databases and one scratch role that the operator creates and drops. It is the procedure's evidence, not the live drill.

Rules:

- `npm run db:up` starts the shared Compose database. Use it only for the scratch databases. Never migrate the shared `eoo` database. The Compose superuser is used for steps 1 and 13 only.
- Unset every provider variable by name, in every shell and process of the drill: `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `LLM_PRIMARY_API_KEY`, `LLM_FALLBACK_API_KEY`, and the `LLM_PRIMARY_*` and `LLM_FALLBACK_*` overrides (`src/llm/providers.ts`). Check the names with `git grep -n -E "LLM_(PRIMARY|FALLBACK)_|OPENAI_API_KEY|ANTHROPIC_API_KEY" -- app src lib cloudflare scripts components` before you start.
- Block provider egress for every app and script of the drill: no network for the process, or a host firewall rule that refuses outbound connections except to the local database. The method is the operator's to choose, and to record.
- Never open `/settings` on a drill app, and never press "Test key". The page's `LiveModels` decrypts the saved key and calls the provider's model list (`app/settings/page.tsx`, `src/llm/models-live.ts`). `testKey` makes a model call (`app/settings/actions.ts`).
- No step starts a story, a build or a cover. Do not open the reading page or the author stories page (section 3, step 12).

Shell guard, run before each command that touches a database (`DRILL_SRC` or `DRILL_TGT` in turn):

```
node -e 'const u = new URL(process.env.DRILL_SRC); if (!["localhost", "127.0.0.1"].includes(u.hostname) || !u.pathname.startsWith("/drill_")) { console.error("refused: not a local drill database"); process.exit(1) } console.log("guard ok")'
```

The app's own guard, `lockToLocalDatabase()` (`src/db/local-only.ts`, covered by `tests/db-local-only.test.ts`), applies to the drill's TypeScript files. `npm run db:migrate` (`scripts/migrate.ts`) and `npm run auth:user` (`scripts/auth-user.ts`) do not lock, so the shell guard is what protects them.

1. **Scratch role and databases** (the Compose superuser, once):

   ```
   umask 077
   mkdir -p .data/drill
   STAMP=$(date +%s)
   ROLE=drill_$STAMP
   SRC=drill_src_$STAMP
   TGT=drill_tgt_$STAMP
   PW=$(openssl rand -hex 16)
   printf '%s\n' "$PW" > .data/drill/pw.txt
   PGPASSWORD=eoo psql -h 127.0.0.1 -p 54391 -U eoo -d eoo -v ON_ERROR_STOP=1 -q <<SQL
   create role $ROLE login password '$PW';
   create database $SRC owner $ROLE;
   create database $TGT owner $ROLE;
   SQL
   for db in "$SRC" "$TGT"; do PGPASSWORD=eoo psql -h 127.0.0.1 -p 54391 -U eoo -d "$db" -v ON_ERROR_STOP=1 -q -c 'create extension if not exists vector;'; done
   export DRILL_SRC="postgres://$ROLE:$PW@127.0.0.1:54391/$SRC"
   export DRILL_TGT="postgres://$ROLE:$PW@127.0.0.1:54391/$TGT"
   ```

   The extension is created by the superuser in both databases, so the scratch role does not have to be superuser.

2. **Migrate the source** (guard first). It applies every file in `db/migrations/`:

   ```
   DATABASE_URL="$DRILL_SRC" npm run db:migrate
   ```

3. **Synthetic accounts**: an author W and two readers, A and B. Keep each password in a file made with `umask 077`, and pass it through the environment, never on the command line or in the record:

   ```
   (umask 077; printf '%s\n' "$(openssl rand -hex 12)" > .data/drill/pw-a.txt)
   DATABASE_URL="$DRILL_SRC" BETTER_AUTH_URL=http://localhost:3000 AUTH_PASSWORD="$(cat .data/drill/pw-a.txt)" npm run auth:user -- --email author@drill.invalid --name "Drill author" --author
   DATABASE_URL="$DRILL_SRC" BETTER_AUTH_URL=http://localhost:3000 AUTH_PASSWORD="$(cat .data/drill/pw-a.txt)" npm run auth:user -- --email reader-a@drill.invalid --name "Drill reader A"
   DATABASE_URL="$DRILL_SRC" BETTER_AUTH_URL=http://localhost:3000 AUTH_PASSWORD="$(cat .data/drill/pw-a.txt)" npm run auth:user -- --email reader-b@drill.invalid --name "Drill reader B"
   ```

   `BETTER_AUTH_URL` is the local origin you run the app on. Without it, Better Auth warns that callbacks may not work. `auth:user` prints the new id; keep it, do not print it into the record.

4. **Drill key and synthetic value.** The drill key is a new key for this rehearsal, not the production key. Its file is the drill's escrow copy. The synthetic value is what the check must recover. Neither is echoed:

   ```
   export DRILL_KEY_FILE=.data/drill/key.env
   export DRILL_EXPECT_FILE=.data/drill/expected.txt
   (umask 077; printf 'KEY_ENCRYPTION_KEY=%s\n' "$(openssl rand -base64 32)" > "$DRILL_KEY_FILE")
   (umask 077; printf 'drill-%s\n' "$(openssl rand -hex 12)" > "$DRILL_EXPECT_FILE")
   ```

5. **Seed the fixture** (no model call). `.data/drill/seed.ts` builds one public world owned by W, one private edition owned by A with one completed chapter, A's saved key, and A's library position. It mirrors `setup()` in `tests/story-publishing.test.ts` and the shelf template in `tests/shelf-fixture.ts`, without vitest. It writes only ids to `.data/drill/record.json`. Save it as shown, run it from the checkout, then run:

   ```
   AUTHOR_ID=$(psql "$DRILL_SRC" -At -c "select id from auth_user where email='author@drill.invalid'")
   READ_A=$(psql "$DRILL_SRC" -At -c "select id from auth_user where email='reader-a@drill.invalid'")
   env -u OPENAI_API_KEY -u ANTHROPIC_API_KEY -u LLM_PRIMARY_API_KEY -u LLM_FALLBACK_API_KEY DRILL_DB="$DRILL_SRC" DRILL_KEY_FILE="$DRILL_KEY_FILE" DRILL_EXPECT_FILE="$DRILL_EXPECT_FILE" DRILL_AUTHOR_ID="$AUTHOR_ID" DRILL_READER_A="$READ_A" npx tsx .data/drill/seed.ts
   ```

   The library position is the `eoo:place:<slug>` key: a JSON value `{storyId, at, readAt}`, where `at` is a `number.number` string (the paragraph last in view, per the comment in `src/library/schema.ts`). The edition record is `eoo:edition:<slug>`, with the same `storyId`. The seed writes both with `checkPush` and `pushEntries` (`src/library/schema.ts`, `src/library/store.ts`), the same path a browser push takes. Verification is by reading the rows (step 8). A fresh browser sign-in would also exercise `pullEntries` and `components/LibrarySync.tsx`; that check was not run.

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

   const env = (name: string) => {
     const value = process.env[name];
     if (!value) throw new Error(`${name} is not set`);
     return value;
   };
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
     const url = env("DRILL_DB");
     if (!new URL(url).pathname.slice(1).startsWith("drill_")) throw new Error("refusing: not a drill database");
     process.env.DATABASE_URL = url;
     lockToLocalDatabase();
     process.env.KEY_ENCRYPTION_KEY = keyFrom(env("DRILL_KEY_FILE"));
     const value = readFileSync(env("DRILL_EXPECT_FILE"), "utf8").trim();
     const author = env("DRILL_AUTHOR_ID");
     const readerA = env("DRILL_READER_A");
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
       const now = Date.now();
       const checked = checkPush(
         [
           { key: "eoo:edition:drill-tale", value: JSON.stringify({ storyId, title: "Tale of Drill", readAt: now }) },
           { key: "eoo:place:drill-tale", value: JSON.stringify({ storyId, at: "1.4", readAt: now }) },
         ],
         now,
       );
       if (!checked.ok) throw new Error(checked.error);
       const pushed = await pushEntries(db, readerA, checked.entries);
       if (!pushed.ok) throw new Error(pushed.error);
       writeFileSync(".data/drill/record.json", JSON.stringify({ worldId, storyId, planId, bookId, position: { key: "eoo:place:drill-tale", at: "1.4" } }, null, 2));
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

   Expected output: `seeded: …`. Any `ERROR:` line stops the drill. Nothing is printed from the key or the value.

6. **Restore point.** Record the time, then dump the source with `pg_dump` inside the Compose container, which runs the server's own version (`edition-of-one-db-1`, as `scripts/cloud-copy.ts` does). Then add one row after the dump, so the check can show a missing record:

   ```
   export DRILL_DUMP=.data/drill/restore-point.dump
   date -u +"restore point (UTC): %Y-%m-%dT%H:%M:%SZ"
   docker exec edition-of-one-db-1 pg_dump -U "$ROLE" -d "$SRC" -Fc --no-owner --no-privileges > "$DRILL_DUMP"
   psql "$DRILL_SRC" -q -c "insert into reader_store (user_id, key, value, read_at) values ('$READ_A', 'eoo:place:drill-after-snapshot', '{\"storyId\":\"00000000-0000-4000-8000-000000000001\",\"at\":\"1.9\",\"readAt\":1}', 1);"
   ```

7. **Restore into the new target** (the extension already exists there, from step 1). Keep the log. Exactly one ignored error is expected, `must be owner of extension vector`, because the superuser owns the extension. Any other error means the restore failed:

   ```
   docker exec -i edition-of-one-db-1 pg_restore -U "$ROLE" -d "$TGT" --no-owner --no-privileges < "$DRILL_DUMP" > .data/drill/restore.log 2>&1 || true
   grep -v -E "must be owner of extension vector|errors ignored on restore" .data/drill/restore.log
   ```

   Empty output from the `grep` is the pass. `pg_restore`'s own summary line says one error was ignored.

8. **Verify the target** (read-only queries; the `DRILL_TGT` URL stays in the shell):

   ```
   psql "$DRILL_TGT" -At -c "select max(name) from kysely_migration"
   psql "$DRILL_TGT" -At -c "select name, default_version from pg_available_extensions where name = 'vector'"
   psql "$DRILL_TGT" -At -c "select count(*) from pg_extension where extname = 'vector'"
   psql "$DRILL_TGT" -At -c "select count(*) from world where owner_id = '$AUTHOR_ID'"
   psql "$DRILL_TGT" -At -c "select visibility, count(*) from story where reader_id = '$READ_A' group by visibility"
   psql "$DRILL_TGT" -At -c "select count(*) from story_chapter c join story s on s.id = c.story_id where s.reader_id = '$READ_A' and c.complete"
   psql "$DRILL_TGT" -At -c "select key from reader_store where user_id = '$READ_A' order by key"
   ```

   Expected in this rehearsal: the highest migration file in `db/migrations/`; `vector` available and installed; one world; the edition is private (the story-publishing test asserts the same default); one completed chapter; and the library keys `eoo:edition:drill-tale` and `eoo:place:drill-tale`. The key `eoo:place:drill-after-snapshot` is **missing by design**: it was added after the restore point. Record it as a missing record.

   Compare each count with the same query on `$DRILL_SRC`. Any other difference is a missing record that must be recorded.

9. **Escrow check, offline.** The digest is a quick pre-check that the key is the one that sealed the rows. It does not decrypt, and it prints 16 characters:

   ```
   grep '^KEY_ENCRYPTION_KEY=' "$DRILL_KEY_FILE" | cut -d= -f2- | openssl base64 -d | shasum -a 256 | cut -c1-16
   psql "$DRILL_TGT" -At -c "select key_kid from reader_key where reader_id = '$READ_A'"
   ```

   The two values must match. `e3b0c44298fc1c14` is the digest of empty input: it means the read failed, not a match. The digest is the one `masterKid()` computes in `src/keys/crypto.ts`.

   The decrypt check is the required one. Save `.data/drill/check-key.ts` as shown, then run it from the checkout with provider variables unset and egress blocked. It decrypts A's saved key in memory with `openReaderKey` (`src/keys/store.ts`, a local select and decrypt with no provider call), compares it with the synthetic value, and prints only `PASS` or `FAIL`. It never prints the key, the value or the ciphertext:

   ```
   env -u OPENAI_API_KEY -u ANTHROPIC_API_KEY -u LLM_PRIMARY_API_KEY -u LLM_FALLBACK_API_KEY DRILL_DB="$DRILL_TGT" DRILL_KEY_FILE="$DRILL_KEY_FILE" DRILL_EXPECT_FILE="$DRILL_EXPECT_FILE" DRILL_READER_A="$READ_A" npx tsx .data/drill/check-key.ts
   ```

   Also run it once with a throwaway key file (made the same way as the drill key, into `.data/drill/wrong.env`). It must print `FAIL`. Run it once against a database whose name does not start with `drill_`: it must refuse.

   ```ts
   import { readFileSync } from "node:fs";
   import { createDb } from "@/src/db";
   import { lockToLocalDatabase } from "@/src/db/local-only";
   import { openReaderKey } from "@/src/keys/store";

   const env = (name: string) => {
     const value = process.env[name];
     if (!value) throw new Error(`${name} is not set`);
     return value;
   };

   async function main() {
     const url = env("DRILL_DB");
     if (!new URL(url).pathname.slice(1).startsWith("drill_")) throw new Error("refusing: not a drill database");
     process.env.DATABASE_URL = url;
     lockToLocalDatabase();
     const line = readFileSync(env("DRILL_KEY_FILE"), "utf8").split("\n").find((l) => l.startsWith("KEY_ENCRYPTION_KEY="));
     if (!line) throw new Error("no key line in the drill key file");
     process.env.KEY_ENCRYPTION_KEY = line.slice("KEY_ENCRYPTION_KEY=".length).trim();
     const expected = readFileSync(env("DRILL_EXPECT_FILE"), "utf8").trim();
     const db = createDb();
     try {
       const opened = await openReaderKey(db, env("DRILL_READER_A"));
       console.log(opened !== null && opened.apiKey === expected ? "PASS" : "FAIL");
     } finally {
       await db.destroy();
     }
   }

   main().catch((error: unknown) => {
     console.log(`ERROR: ${error instanceof Error ? error.message : "check failed"}`);
     process.exitCode = 1;
   });
   ```

   `openReaderKey` logs "reader key unreadable" on a mismatch, which is not key material. The last line is the result.

10. **Missing art and assets.** NOT RUN in this rehearsal: it needs the running app and a browser. The app reads drawn pictures from `PLATES_DIR` when no R2 binding is present (`platesDir()` and `storeFor()` in `src/plates/files.ts`). A picture's rating record sits beside it as `.json`, and `writePlate` writes `{ rating, … }` into it. Then:
    - Missing art: with no picture file for the title's place, `coverOf` in `lib/titles.ts` gives the type-only cover, and `app/plates/[world]/[place]/route.ts` answers 404.
    - Restored art: copy a known synthetic WebP and a rating record (`rating` equal to the world's rating, `teens` in this fixture) into `"$PLATES_DIR"/<world id>/<place id>.webp` and `.json`, then reload the title. `components/CoverPicture.tsx` shows the picture, and falls back to the type-only cover if the image fails to load.
    - The place must be the one the title's opening line names (`matchPlace`, `src/plates/resolve.ts`). The fixture has no place entity, so the operator adds one by SQL first, against the scratch database only.
    - Asset listing: `PLATES_DIR="<scratch folder>" npm run cloud:plates -- --dry-run` lists files and writes nothing (`scripts/cloud-plates.ts`). It is not a restore check on its own, since a listed file may not render.
    - Do not run a real upload. `cloud:plates` writes only to `ifstori-plates`, the production bucket; the name is fixed in the script. A restore bucket, and a way to point an upload at it, is a missing capability.

11. **Authorised read and refusal.** NOT RUN in this rehearsal: it needs the running app and a browser, with provider variables unset and egress blocked. Sign in as A and open `/books`, and the edition at its `/e/<id>` address (check `app/e/` for which id the page expects). Then sign in as B and open the same address: B must be refused. Record what the app shows. Never open `/settings`.

12. **Duplicate jobs.** The local app has no `WORK` binding, so `src/work/index.ts` runs queued work in the same process after the response. With provider variables unset and egress blocked, nothing is paid, but do not open the reading page (`app/worlds/reading/[jobId]/page.tsx`) or the author stories page (`app/worlds/[worldId]/stories/page.tsx`), because either can queue or start work.

13. **Cleanup.** Drop the scratch databases and the role, then remove the drill's files. Keep nothing that holds a password or a key:

    ```
    PGPASSWORD=eoo psql -h 127.0.0.1 -p 54391 -U eoo -d eoo -q -c "drop database $SRC;" -c "drop database $TGT;" -c "drop role $ROLE;"
    rm -rf .data/drill
    ```

14. **Record.** The elapsed time from the start of step 7 to the last check; the restore point time from step 6; the simulated incident time (when you decided the restore was needed); the missing records by table (step 8); the escrow line (step 9, `PASS` or `FAIL`); and each check as pass, fail or not run.

### 4. Sign-off record

Keep this in the operator's record, not in git or in a chat:

- Drill date, operator, and mode (local rehearsal, or live if separately authorised):
- Simulated incident time, and restore point time (UTC):
- Elapsed time, and missing records by table (including `eoo:place:drill-after-snapshot` for a rehearsal):
- Observed against the targets in section 2:
- **Offline key check (`check-key.ts`): PASS or FAIL (required).** The digest pre-check matches: yes or no.
- Checks (pass, fail or not run): schema version, extension, ownership, progress, authorised read, refusal, missing-art fallback, restored art, asset listing, duplicate-job guard:
- Missing capabilities named (for example: a restore bucket, a queue drain command, a Worker restore target):
- UNVERIFIED steps still open:
- Next rehearsal (date):
- Who may switch traffic to the restored target:
- How to go back to the original target: section 6, step 7 (live only).
- Operator and date of sign-off:

**If recovery is impossible, pause expansion (new readers, new books or more traffic) and name the missing capability.** The B1 review reads this record (`plan/roadmap/04-operations.md`).

### 5. Optional production key check (operator-only, read-only, outside the rehearsal)

This compares the copy you hold with the key that sealed the saved keys in production. It needs an approved read-only role or transaction on the production database. Do not source `scripts/cloud/env.sh` for it; read the key line from the file, as in section 3, step 9. Record the aggregate only: match, no match, or no rows. An empty table is inconclusive. A match identifies the key that sealed the stored rows. It does not identify the current Worker secret: UNVERIFIED: operator to confirm with the provider whether a Worker secret can be read back.

```
select distinct key_kid from reader_key;
```

### 6. Operator-only incident checklist (live; needs separate authorisation)

Nothing in this section is part of the rehearsal. Every step changes the production queue, Hyperdrive or traffic. Get separate authorisation first. Every provider mechanic here is UNVERIFIED: operator to confirm with the provider.

The commands below are taken from the installed wrangler (4.172.1), from `node_modules/wrangler/wrangler-dist/cli.js`, by reading its source. Nothing was run. Check the flags on the operator's machine before use.

- `npx wrangler queues pause-delivery <queue>` and `npx wrangler queues resume-delivery <queue>`: the queue name is positional.
- `npx wrangler queues info <queue>`.
- `npx wrangler queues purge <queue> --force`: `--force` is a boolean option. What it skips is UNVERIFIED.
- `npx wrangler hyperdrive update <config id> --connection-string <original connection string>`: the config ID is positional, and `--connection-string` is one of the shared options. The config ID is in `wrangler.jsonc`, and the connection string is in the escrow copy. Neither goes into this file or the record. A connection string on the command line is visible to `ps` while the command runs (`scripts/cloud/setup.sh` says the same).

Order of steps:

1. **Stop new sends first.** Every queue send goes through `src/work/index.ts` (`later`, `enqueue`, `startBuildRunner`), and some page loads send too (section 3, step 12). Stop the paths that produce them before you touch the queue. UNVERIFIED: how to do this for the deployed Worker.
2. **Stop new deliveries:** `npx wrangler queues pause-delivery ifstori-work`. UNVERIFIED: what happens to in-flight messages.
3. **Account for in-flight work.** Check `npx wrangler queues info ifstori-work` and `npx wrangler tail`. Record each message's kind and id from the logs before anything is removed. Do not run a consumer to clear the backlog: consuming executes the messages, and story work calls paid models.
4. **Verify the backlog, then purge only what is left:** `npx wrangler queues purge ifstori-work --force`. Purge after step 3, not instead of it. UNVERIFIED: whether a purge affects messages already delivered or being retried.
5. **Reconcile restored pending jobs before any consumer resumes.** On the restored database, read the build jobs and stories that were queued or running at the restore point (`build_job`, `story`, `story_plan_pool`, from `src/db/types.ts`). Decide for each one whether it is re-queued. Check first, because a reading page can re-queue a build (section 3, step 12).
6. **Resume only then:** `npx wrangler queues resume-delivery ifstori-work`, then re-enable the producers, then watch `npx wrangler tail`.
7. **Switch the database back, if needed:** `npx wrangler hyperdrive update <config id> --connection-string <original connection string>`, with the original string from the escrow copy. Then check the site.
8. **Code only:** `npx wrangler rollback` changes code, never data (DEPLOY.md, "Rolling back").

### 7. Limits

- The local rehearsal is evidence for the procedure only.
- Out of scope: restoring into a Worker. A Worker target needs its own Worker with isolated Hyperdrive and R2 bindings, and no production routes or queue binding. UNVERIFIED: not described or tested here.
- The repository has no backup job, restore script or seed script. The seed and check files in this section are the operator's, kept under `.data/`, which git ignores.
- `npm run key-recall` compares a world with an answer key (`scripts/key-recall.ts`). It does not open or recover keys.
- `npm run spike:queue` posts to the deployed site by default. `--url` or `SPIKE_URL` override that (`scripts/spike-queue.ts`). It starts work on whichever site it reaches, so it is not part of the drill and must not be pointed at a drill target.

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
