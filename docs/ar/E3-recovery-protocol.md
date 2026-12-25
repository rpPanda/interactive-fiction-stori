# AR-E3 — Recovery checklist (local proof vs cloud-only), fix round 1

**Base** `3a1ceeb`. Worktree `ar-integration` at `3a1ceeb`, clean. Owner checkout at `3a1ceeb`, not written. Source reads used the worktree; CodeGraph indexes only the owner checkout (same base).

**Run while investigating:** file reads and searches; `docker ps`, `docker inspect` and `docker network inspect` (read-only); `--version` checks; a `sandbox-exec -p` syntax check on `/usr/bin/true`; one egress probe (I5, inline profile); dry shell tests of the wrapper's refusals; read-only catalog queries and `pg_dump`/`pg_restore -l` pipes against `eoo` on `ar-pg` (no file written, nothing created). **Not run:** the drill databases, migrations, the seed, npm/npx/vitest, the app, `docker cp`, writes through `docker exec`, wrangler, providers, email, cloud.

## 0. Inherited targets (DEPLOY §2, unchanged)

- RPO: at most 1 hour (owner, 2026-12-17). Neon history is 6 hours; no independent snapshot exists (DEPLOY §1, §7).
- RTO: at most 5 minutes to a queryable Neon target. Measured 118.224 s and 212.816 s (DEPLOY §4). Worker, queue and traffic recovery are untested.
- Local elapsed time is not RTO evidence.

## 1. Drill environment

- **Database:** container `ar-pg` (`pgvector/pgvector:pg18`) on `127.0.0.1:54511`, user, password and database `eoo` (RULES.md lines 18 and 20; `docker inspect`). The drill creates `drill_src_<stamp>` and `drill_tgt_<stamp>` inside it. No drill role: the approved `eoo` credentials are used.
- **Refused:** port 54391 and its `db-data` volume (`docker-compose.yml`), `wrangler.jsonc:32`, `edition-of-one-db-1`, and DEPLOY §3.1–§3.2 as written. Never run `npm run db:up`, `docker compose` or `npm run cf:preview`.
- **Stop rule:** if `ar-pg` is not running, stop and report.
- **Scratch:** `DRILL_DIR` under `/private/var/folders/2y/fvc2nn_n1rj4fcv3m1qnr3qw0000gn/T/opencode/ar/` holds the egress profile, dumps, key files and media. `WT` is the scratch worktree. The drill adds untracked `WT/.data/drill/` and `WT/tests/drill-target.test.ts`; §7 removes them.

## 2. Fixtures (source, before the restore point; no model call)

- **Seed** (DEPLOY "Appendix: drill code", `seed.ts`, copied verbatim): book `drill-book`; world "Drill world" (W), public, rated teens, ready; edition S for reader A, private as seeded (the withdrawal step below makes it public). Whether a chapter-1 row exists is unverified; Appendix C checks it.
- **Prior version:** `drill-ops prior W` makes one edit after the edition began. Check: source max `operation.seq` for W > S `world_seq`.
- **Media name from the pinned style:** `drill-ops style W` prints the pinned style (`src/plates/style.ts:19,43`). `plate-landscape@1` is the legacy style and keeps `<PLACE>.webp` (`src/plates/files.ts:23`). Any other style is `<PLACE>.<id>.<version>.webp`. The verdict's formula is invalid for the legacy style: `parsePlateName` rejects `<PLACE>.plate-landscape.1.webp` (`files.ts:40`). The sidecar is `<name without .webp>.json` = `{"rating":"teens"}`, which fits a teens world (`files.ts:78,223`).
- **Withdrawn edition:** S is made `public` and gets `removed_at` and `removed_by` = W before the restore point, so that `removed_at` alone decides what reader B may open. Its owner keeps it by design (`src/publishing/visibility.ts:97`).
- **Pending build:** one `build_job`, status `running`, lease expired.
- **Expired text:** one `model_call` 91 days old with a non-empty `request`. **Expired milestone:** one `reading_milestone` 91 days old.
- **Media:** one synthetic picture under `plates-src/W/`: random bytes, which the route serves without decoding.

## 3. Setup, wrapper and egress (once per shell)

```bash
WT=/Users/ruddhipanda/.local/share/opencode/worktree/086e12a83445aa629ad0ae9d586b75b45b207a47/ar-integration
export DRILL_DIR="$(mktemp -d /private/var/folders/2y/fvc2nn_n1rj4fcv3m1qnr3qw0000gn/T/opencode/ar/drill.XXXXXX)"
STAMP=$(date +%s); SRC=drill_src_$STAMP; TGT=drill_tgt_$STAMP
cd "$WT" && mkdir -p .data/drill
cat > "$DRILL_DIR/egress.sb" <<'SB'
(version 1)
(allow default)
(deny network-outbound)
(allow network-outbound (remote ip "localhost:*"))
(deny network-inbound)
(allow network-inbound (local ip "localhost:*"))
(allow network-bind (local ip "localhost:*"))
(allow network-bind (local unix-socket (subpath "/private/var/folders")))
(allow network-inbound (local unix-socket (subpath "/private/var/folders")))
(allow network-outbound (remote unix-socket (subpath "/private/var/folders")))
SB
# The only database path. It builds the URL for three databases on ar-pg and refuses any other mode, name or URL argument.
drill() {  # drill admin|src|tgt -- cmd [args]
  local mode="$1" db
  shift; [ "$1" = "--" ] && shift
  case "$mode" in admin) db=postgres ;; src) db=$SRC ;; tgt) db=$TGT ;; *) db= ;; esac
  case "$db" in postgres|drill_src_[0-9]*|drill_tgt_[0-9]*) ;; *) echo "refused: database" >&2; return 1 ;; esac
  case "$*" in *DATABASE_URL=*|*PG[A-Z]*=*) echo "refused: endpoint in arguments" >&2; return 1 ;; esac
  env -i PATH="$PATH" HOME="$HOME" TMPDIR="$TMPDIR" DATABASE_URL="postgres://eoo:eoo@127.0.0.1:54511/$db" sandbox-exec -f "$DRILL_DIR/egress.sb" "$@"
}
# Probes and curl only: no database URL.
sbx() { env -i PATH="$PATH" HOME="$HOME" TMPDIR="$TMPDIR" sandbox-exec -f "$DRILL_DIR/egress.sb" "$@"; }
```

Never pass `psql -h`, `-p`, `-d` or `-U` through `drill`: the URL is the only endpoint. Local file tools (`cp`, `shasum`, `diff`, `grep`, `sort`, `comm`, `head`, `uuidgen`, `git -C`) make no network call and run unwrapped. `docker` is not wrapped (it needs the Docker socket); the `pg_dump` and `pg_restore` it starts run inside `ar-pg`.

- **Scope of egress control.** `sandbox-exec` and I5 bind host processes only. The processes that `docker exec` starts (`pg_dump`, `pg_restore`, and the `pg_restore -l` and `--schema-only` reads in G1) run inside `ar-pg`, outside the sandbox. **Container network egress is not blocked:** `ar-pg` is attached only to Docker's `bridge` network, and `docker network inspect bridge` reports `internal=false`. No outbound attempt from the container was made. The lead decided not to reconfigure or stop `ar-pg`, which other tests use. Gates G0–G2 (§4) limit what the database can reach; they do not stop a process in the container from opening a socket.

- **I1** `git -C "$WT" rev-parse --short HEAD` prints `3a1ceeb`; `git -C "$WT" status --porcelain --untracked-files=no` prints nothing; no `.env*` in `$WT`.
- **I2** `$SRC` and `$TGT` come only from `STAMP`. Neither exists before step 1.
- **I3** `docker ps --filter name=^ar-pg$ --format '{{.Ports}}'` prints `127.0.0.1:54511->5432/tcp`.
- **I4** `drill tgt -- env | grep -v -E '^(PATH|HOME|TMPDIR|DATABASE_URL)='` prints nothing. Never source `scripts/cloud/env.sh`.
- **I5** Egress proof for host processes, before every restore. Expected output: `localhost: connected | outbound: EPERM`. Anything else stops the run.

```bash
sbx node -e 'const net=require("net");const probe=(port,host)=>new Promise((ok)=>{const s=net.connect(port,host);s.setTimeout(3000,()=>{s.destroy();ok("timeout")});s.on("connect",()=>{s.destroy();ok("connected")});s.on("error",(e)=>ok(e.code))});probe(54511,"127.0.0.1").then((a)=>probe(80,"192.0.2.1").then((b)=>console.log("localhost:",a,"| outbound:",b)))'
```

  This probe ran once in this investigation with an inline profile (`-p`, same policy) and printed that line. The `-f` file form is untested.

- **I6** `MAIL_FROM` unset (`src/auth/mail.ts:12–17`).
- **I7** Target app only: `PLATES_DIR=$DRILL_DIR/plates-tgt`, `STORY_ART_DIR=$DRILL_DIR/story-art` (`src/plates/files.ts:44,47`).
- **I8** `createDb()` (`src/db/index.ts:10`) and `scripts/migrate.ts:5` fall back to the shared `eoo` on 54391 when `DATABASE_URL` is unset. `drill` always sets it.
- **I9** The app runs only as `drill tgt -- … npm run dev`. Not `cf:preview` (`wrangler.jsonc:32`).
- **I10** Before the app starts, the target holds S and lacks `eoo:place:drill-after-snapshot` (R12).
- **I11** [cloud-only] Worker bindings, secrets, routes and Hyperdrive: not checked here.

## 4. Start order (one shell, `cd "$WT"`; stop on any failure)

Gates G0–G2 are stop gates. Each must print exactly the value stated; anything else stops the run before the next step (§7, then report). They test the outbound-capable surface: subscriptions, foreign data wrappers, servers, user mappings and foreign tables; extensions other than `plpgsql` and `vector`; languages other than `plpgsql` and `sql`; any function body containing `PROGRAM`; and `archive_*`, `restore_command`, `primary_conninfo` and `*_preload_libraries`, both instance-wide and in `pg_db_role_setting`. The gate SQL ran read-only against `eoo` on `ar-pg`, and the G1 patterns ran on piped `eoo` dump output. None has run yet on `drill_src`, the drill dump or `drill_tgt`.

1. **[local-proof]** I1–I5. Self-test: `drill tgt -- env DATABASE_URL=postgres://eoo:eoo@127.0.0.1:54391/eoo true` must print `refused` and exit 1. Save Appendix B as `.data/drill/drill-ops.ts`, and Appendix A's two scripts as `.data/drill/seed.ts` and `.data/drill/check-key.ts`. Then create the databases; the count must be 0 first:

```bash
drill admin -- sh -c 'psql "$DATABASE_URL" -X -At -f -' <<SQL
select count(*) from pg_database where datname in ('$SRC', '$TGT');
SQL
drill admin -- sh -c 'psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -q -f -' <<SQL
create database $SRC;
create database $TGT;
SQL
```

2. **[local-proof]** `drill src -- npm run -s db:migrate`. The last migration must be `0047_world_address` (0004 and 0031 are absent).
3. **[local-proof]** Accounts and keys (DEPLOY §3.2 steps 3–4, through `drill`):

```bash
(umask 077; printf '%s\n' "$(openssl rand -hex 12)" > "$DRILL_DIR/pw-a")
for spec in "author@drill.invalid|Drill author|--author" "reader-a@drill.invalid|Drill reader A|" "reader-b@drill.invalid|Drill reader B|"; do
  IFS='|' read -r email name flag <<EOF
$spec
EOF
  drill src -- env BETTER_AUTH_URL=http://localhost:3000 AUTH_PASSWORD="$(cat "$DRILL_DIR/pw-a")" npm run -s auth:user -- --email "$email" --name "$name" $flag
done
IDS=$(drill src -- sh -c 'psql "$DATABASE_URL" -X -At -f -' <<'SQL'
select email || '|' || id from auth_user where email like '%@drill.invalid';
SQL
)
AUTHOR_ID=$(printf '%s\n' "$IDS" | awk -F'|' '$1=="author@drill.invalid"{print $2}')
READ_A=$(printf '%s\n' "$IDS" | awk -F'|' '$1=="reader-a@drill.invalid"{print $2}')
READ_B=$(printf '%s\n' "$IDS" | awk -F'|' '$1=="reader-b@drill.invalid"{print $2}')
(umask 077; printf 'KEY_ENCRYPTION_KEY=%s\n' "$(openssl rand -base64 32)" > "$DRILL_DIR/key.env")
(umask 077; printf 'KEY_ENCRYPTION_KEY=%s\n' "$(openssl rand -base64 32)" > "$DRILL_DIR/wrong.env")
(umask 077; printf 'drill-%s\n' "$(openssl rand -hex 12)" > "$DRILL_DIR/expected")
```

4. **[local-proof]** Seed (no model call): `drill src -- npx tsx .data/drill/seed.ts "$DRILL_DIR/key.env" "$DRILL_DIR/expected" "$AUTHOR_ID" "$READ_A"`. Expect `seeded:` and exit 0. Then:

```bash
STORY=$(node -p 'require("./.data/drill/record.json").storyId')
WORLD=$(drill src -- sh -c 'psql "$DATABASE_URL" -X -At -f -' <<SQL
select world_id from story where id = '$STORY';
SQL
)
drill src -- sh -c 'psql "$DATABASE_URL" -X -At -c "select count(*) from model_call"'   # must print 0
```

5. **[local-proof]** Source fixtures (§2), then `vars.sh` for a second shell:

```bash
drill src -- npx tsx .data/drill/drill-ops.ts prior "$WORLD"
STYLE=$(drill src -- npx tsx .data/drill/drill-ops.ts style "$WORLD" | tail -n 1 | sed 's/^style: //')
PLACE=$(uuidgen | tr 'A-Z' 'a-z')
drill src -- sh -c 'psql "$DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -f -' <<SQL
insert into build_job (id, work_id, world_id, status, rights_answer, lease_until, reader_id)
  select gen_random_uuid(), ws.work_id, ws.world_id, 'running', 'public_domain_us', now() - interval '1 hour', w.owner_id
  from world_source ws join world w on w.id = ws.world_id where ws.world_id = '$WORLD';
update story set visibility = 'public', removed_at = now(), removed_by = (select owner_id from world where id = '$WORLD') where id = '$STORY';
insert into reading_milestone (story_id, kind, chapter, created_at) values ('$STORY', 'finished', 0, now() - interval '91 days');
insert into model_call (id, stage, prompt_id, prompt_version, provider, model, settings, request_sha256, request, latency_ms, attempt, fallback_used, cost_usd, created_at)
  values (gen_random_uuid(), 'drill', 'drill.retention', 1, 'drill', 'none', '{}', encode(sha256('drill'::bytea), 'hex'), '{"note":"synthetic, not a model call"}', 0, 1, false, 0, now() - interval '91 days');
SQL
[ "$STYLE" = plate-landscape@1 ] && NAME="$PLACE.webp" || NAME="$PLACE.${STYLE%@*}.${STYLE#*@}.webp"
mkdir -p "$DRILL_DIR/plates-src/$WORLD"
head -c 4096 /dev/urandom > "$DRILL_DIR/plates-src/$WORLD/$NAME"
printf '{"rating":"teens"}' > "$DRILL_DIR/plates-src/$WORLD/${NAME%.webp}.json"
printf 'WT=%s\nDRILL_DIR=%s\nSTAMP=%s\nSRC=%s\nTGT=%s\nSTORY=%s\nWORLD=%s\nNAME=%s\nREAD_A=%s\nREAD_B=%s\n' "$WT" "$DRILL_DIR" "$STAMP" "$SRC" "$TGT" "$STORY" "$WORLD" "$NAME" "$READ_A" "$READ_B" > "$DRILL_DIR/vars.sh"
```

6. **[local-proof]** Restore point: gate G0 on the source first, then counts, then the time, then the dump and the media backup:

```bash
cat > "$DRILL_DIR/gate.sql" <<'SQL'
set default_transaction_read_only = on;
select 'subscription', subname::text from pg_subscription
union all select 'foreign_data_wrapper', fdwname::text from pg_foreign_data_wrapper
union all select 'foreign_server', srvname::text from pg_foreign_server
union all select 'user_mapping', oid::text from pg_user_mapping
union all select 'foreign_table', ftrelid::regclass::text from pg_foreign_table
union all select 'event_trigger', evtname::text from pg_event_trigger
union all select 'extension', extname::text from pg_extension where extname not in ('plpgsql', 'vector')
union all select 'language', lanname::text from pg_language where lanname not in ('internal', 'c', 'sql', 'plpgsql')
union all select 'function', p.oid::regprocedure::text from pg_proc p join pg_language l on l.oid = p.prolang join pg_namespace n on n.oid = p.pronamespace where n.nspname not in ('pg_catalog', 'information_schema') and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e') and (l.lanname not in ('sql', 'plpgsql') or p.prosrc ~* '\yprogram\y')
union all select 'setting', name || '=' || setting from pg_settings where name in ('archive_mode', 'archive_command', 'archive_library', 'restore_command', 'primary_conninfo', 'shared_preload_libraries', 'local_preload_libraries', 'session_preload_libraries') and (source <> 'default' or (name = 'archive_mode' and setting <> 'off'))
union all select 'role_or_database_setting', setdatabase::text from pg_db_role_setting, unnest(setconfig) as c where c ~ '^(archive_|restore_command|primary_conninfo|shared_preload_libraries|local_preload_libraries|session_preload_libraries)';
SQL
drill src -- sh -c 'psql "$DATABASE_URL" -X -q -At -v ON_ERROR_STOP=1 -f -' < "$DRILL_DIR/gate.sql"   # G0, before the dump: must print nothing
cat > "$DRILL_DIR/counts.sql" <<'SQL'
select 'migrations', count(*) from kysely_migration;
select 'world', count(*) from world;
select 'story', count(*) from story;
select 'complete_chapters', count(*) from story_chapter where complete;
select 'reader_key', count(*) from reader_key;
select 'reader_store', count(*) from reader_store;
select 'auth_user', count(*) from auth_user;
select 'model_call', count(*) from model_call;
select 'build_job', count(*) from build_job;
SQL
drill src -- sh -c 'psql "$DATABASE_URL" -X -At -f -' < "$DRILL_DIR/counts.sql" > "$DRILL_DIR/counts.restore-point"
RP=$(node -e 'console.log(new Date().toISOString())')
docker exec ar-pg pg_dump -U eoo -d "$SRC" -Fc --no-owner --no-privileges > "$DRILL_DIR/dump"; echo "restore point $RP; dump exit $?"
cp -R "$DRILL_DIR/plates-src" "$DRILL_DIR/plates-rp"
```

7. **[local-proof]** Incident, after the restore point: one reader key is written and one source picture is lost. Record the key list and the time:

```bash
drill src -- sh -c 'psql "$DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -f -' <<SQL
insert into reader_store (user_id, key, value, read_at) values ('$READ_A', 'eoo:place:drill-after-snapshot', '{"at":"1.9","readAt":1}', 1);
SQL
rm "$DRILL_DIR/plates-src/$WORLD/$NAME"
INCIDENT=$(node -e 'console.log(new Date().toISOString())')
drill src -- sh -c 'psql "$DATABASE_URL" -X -At -f -' > "$DRILL_DIR/keys.incident" <<SQL
select key from reader_store where user_id = '$READ_A' order by key;
SQL
```

8. **[local-proof]** Restore into `$TGT`. The TOC filter must remove exactly one line. Container paths are per run.

```bash
docker cp "$DRILL_DIR/dump" ar-pg:/tmp/drill-$STAMP.dump
docker exec ar-pg pg_restore -l /tmp/drill-$STAMP.dump > "$DRILL_DIR/toc"
grep -c -E ' COMMENT - EXTENSION vector *$' "$DRILL_DIR/toc"            # must print 1, or stop
grep -c ' TABLE DATA ' "$DRILL_DIR/toc"                                   # G1 anchor: must print above 0
grep -E ' (EVENT TRIGGER|SUBSCRIPTION|FOREIGN DATA WRAPPER|FOREIGN SERVER|USER MAPPING|FOREIGN TABLE|PROCEDURAL LANGUAGE|EXTENSION) ' "$DRILL_DIR/toc" | grep -v -E ' EXTENSION (- )?vector( |$)' | wc -l   # G1: must print 0
docker exec -i ar-pg pg_restore --schema-only -f - < "$DRILL_DIR/dump" | grep -c '^CREATE TABLE '   # G1 anchor: must print above 0
docker exec -i ar-pg pg_restore --schema-only -f - < "$DRILL_DIR/dump" | grep -o -i -E 'LANGUAGE [a-z0-9_]+' | grep -v -i -x -E 'LANGUAGE (plpgsql|sql)' | wc -l   # G1: must print 0
docker exec -i ar-pg pg_restore --schema-only -f - < "$DRILL_DIR/dump" | grep -i -E 'CREATE (EVENT TRIGGER|SUBSCRIPTION|SERVER|USER MAPPING|FOREIGN|PROCEDURAL LANGUAGE)|ALTER SYSTEM|archive_|restore_command|primary_conninfo|preload_libraries| PROGRAM' | wc -l   # G1: must print 0 (G1 runs before the restore below)
grep -v -E ' COMMENT - EXTENSION vector *$' "$DRILL_DIR/toc" > "$DRILL_DIR/toc.filtered"
docker cp "$DRILL_DIR/toc.filtered" ar-pg:/tmp/drill-$STAMP.toc
docker exec ar-pg pg_restore --exit-on-error --no-owner --no-privileges -L /tmp/drill-$STAMP.toc -U eoo -d "$TGT" /tmp/drill-$STAMP.dump; echo "restore exit $?"
docker exec ar-pg rm -f /tmp/drill-$STAMP.dump /tmp/drill-$STAMP.toc
mkdir -p "$DRILL_DIR/plates-tgt" && cp -R "$DRILL_DIR/plates-rp/." "$DRILL_DIR/plates-tgt/"
diff <(cd "$DRILL_DIR/plates-rp" && find . -type f | sort | xargs shasum -a 256) <(cd "$DRILL_DIR/plates-tgt" && find . -type f | sort | xargs shasum -a 256) && echo "media: equal to restore point"
test ! -e "$DRILL_DIR/plates-src/$WORLD/$NAME" && echo "media: lost on source, restored on target"
```

9. **[local-proof]** Target checks. G2 runs first and stops the run on any output:

```bash
drill tgt -- sh -c 'psql "$DATABASE_URL" -X -q -At -v ON_ERROR_STOP=1 -f -' < "$DRILL_DIR/gate.sql"   # G2, after the restore: must print nothing
drill tgt -- npm run -s db:migrate                                   # must print "database is up to date"
drill tgt -- sh -c 'psql "$DATABASE_URL" -X -At -f -' < "$DRILL_DIR/counts.sql" > "$DRILL_DIR/counts.tgt"
diff "$DRILL_DIR/counts.restore-point" "$DRILL_DIR/counts.tgt" && echo "counts: equal to the restore point"
drill tgt -- sh -c 'psql "$DATABASE_URL" -X -At -f -' > "$DRILL_DIR/keys.tgt" <<SQL
select key from reader_store where user_id = '$READ_A' order by key;
SQL
comm -23 <(sort "$DRILL_DIR/keys.incident") <(sort "$DRILL_DIR/keys.tgt")  # lost keys: only eoo:place:drill-after-snapshot
READAT=$(node -p 'require("./.data/drill/record.json").readAt')
drill tgt -- sh -c 'psql "$DATABASE_URL" -X -At -f -' <<SQL
select (value::jsonb ->> 'storyId') = '$STORY' and (value::jsonb ->> 'at') = '1.4' and (value::jsonb ->> 'readAt')::bigint = $READAT from reader_store where user_id = '$READ_A' and key = 'eoo:place:drill-tale';
SQL
drill tgt -- npx tsx .data/drill/check-key.ts "$DRILL_DIR/key.env" "$DRILL_DIR/expected" "$READ_A"; echo "decrypt, drill key: exit $?"
drill tgt -- npx tsx .data/drill/check-key.ts "$DRILL_DIR/wrong.env" "$DRILL_DIR/expected" "$READ_A"; echo "decrypt, wrong key: exit $?"
```

   Expected: `counts` equal; the library query prints `t`; `PASS` with exit 0 for the drill key; `FAIL` with exit 1 for the wrong key.

10. **[local-proof]** Quiet check (§5 Q2), app stopped.
11. **[local-proof]** Reconciliation (§5 R-rows). Each row is run on both databases and compared. Only R9 (reservation expiry) and R12 (the incident key exists on the source only) may differ:

```bash
cat > "$DRILL_DIR/reconcile.sql" <<SQL
select 'R1', name from kysely_migration order by name desc limit 1;
select 'R2', id, visibility, removed_at is not null, guest_edition_generation, (select count(*) from operation o where o.world_id = w.id), (select max(seq) from operation o where o.world_id = w.id) from world w where id = '$WORLD';
select 'R3', seq from world_snapshot where world_id = '$WORLD' order by seq;
select 'R4', id, world_seq, read_world_id, read_world_ops, reader_world_id, reader_id, key_owner, visibility, public_id is not null, art_token is not null, removed_at is not null, chronicle_done from story where id = '$STORY';
select 'R5', number, branch, complete, error is not null, gate, lease_until from story_chapter where story_id = '$STORY' order by number, branch;
select 'R5b', count(*), max(seq) from story_operation where story_id = '$STORY';
select 'R6', id, email, role from auth_user where email like '%@drill.invalid' order by email;
select 'R7', count(*) from reader_key where reader_id = '$READ_A';
select 'R8a', id, status, lease_until < now() from build_job where status in ('queued', 'running', 'paused');
select 'R8b', id, state, claimed_until < now() from author_story where state in ('planning', 'writing');
select 'R8c', id, ready_notice from story_plan_pool where ready_notice in ('pending', 'attempting');
select 'R8d', story_id, number, branch, lease_until from story_chapter where complete = false and error is null and lease_until is not null;
select 'R8e', count(*) from story_act_plan where lease_token is not null;
select 'R9a', count(*), coalesce(sum(usd), 0) from spend_reservation where expires_at > now();
select 'R9b', count(*), coalesce(sum(usd), 0) from world_index_reservation;
select 'R10', key_owner is null as site_paid, site, count(*), coalesce(sum(cost_usd), 0), count(*) filter (where cost_usd is null) from model_call group by 2, 3 order by 2, 3;
select 'R11', count(*) from model_call where created_at < now() - interval '90 days' and (request <> '{}'::jsonb or raw_output is not null or parsed is not null);
select 'R11b', count(*) from reading_milestone where created_at < now() - interval '90 days';
select 'R12', count(*) from reader_store where user_id = '$READ_A' and key = 'eoo:place:drill-after-snapshot';
select 'R13', slug, file_sha256, rights_basis, ingest_version from work order by slug;
select 'R14', work_id, publication_order, in_world_order from world_source where world_id = '$WORLD' order by publication_order;
SQL
drill src -- sh -c 'psql "$DATABASE_URL" -X -At -f -' < "$DRILL_DIR/reconcile.sql" > "$DRILL_DIR/rec.src"
drill tgt -- sh -c 'psql "$DATABASE_URL" -X -At -f -' < "$DRILL_DIR/reconcile.sql" > "$DRILL_DIR/rec.tgt"
diff "$DRILL_DIR/rec.src" "$DRILL_DIR/rec.tgt"
```

    Also check on the source: R2's max seq exceeds R4's `world_seq` (the prior-version fixture is present). Record R11 and R11b on the target now: they must be 1 each, or the fixtures are missing.

12. **[local-proof]** Retention, target only: `drill tgt -- npx tsx .data/drill/drill-ops.ts retain`. Then run `reconcile.sql` on the target again: `R11` and `R11b` must read `0`.
13. **[local-proof]** Withdrawal access: `drill tgt -- npx tsx .data/drill/drill-ops.ts withdrawal "$STORY" "$READ_B"`. Expect `PASS` and exit 0.
14. **[local-proof]** Replays and choice (§5 Q4, §6 B6), app stopped. Appendix C must be at `WT/tests/drill-target.test.ts` (untracked):

```bash
drill tgt -- npx vitest run tests/drill-target.test.ts
```

    Both tests must pass. Never run `npm test` in this worktree.

15. **[local-proof]** App, in a second shell: `. "$DRILL_DIR/vars.sh"`, paste the `drill` and `sbx` functions from §3, then `drill tgt -- env PLATES_DIR="$DRILL_DIR/plates-tgt" STORY_ART_DIR="$DRILL_DIR/story-art" BETTER_AUTH_URL=http://localhost:3000 BETTER_AUTH_SECRET="$(openssl rand -hex 24)" npm run dev`. Then §6.
16. **[local-proof]** Stop the app. Then §7.

## 5. Quiescence and duplicate delivery

- **Q1 [local-proof]** No new work. The app stopped means in-process work stopped (`src/work/index.ts:91–118`). A reading-page poll resumes an interrupted build in-process (`src/work/index.ts:125–131`, `src/builder/job/index.ts:114–121`). Keep the build page closed.
- **Q2 [local-proof]** Quiet check, app stopped. Every count must be 0:

```bash
drill tgt -- sh -c 'psql "$DATABASE_URL" -X -At -f -' <<SQL
select 'build', count(*) from build_job where status = 'running' and lease_until > now()
union all select 'candidate', count(*) from author_story where claimed_until > now()
union all select 'chapter', count(*) from story_chapter where complete = false and lease_until > now()
union all select 'act', count(*) from story_act_plan where lease_token is not null and deadline_at > now()
union all select 'other_sessions', count(*) from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid();
SQL
```

- **Q3 [cloud-only]** Pause, backlog, purge and provider quiescence (DEPLOY §6 steps 1–5): unverified. `wrangler queues info` shows configuration only.
- **Q4 [local-proof]** Duplicate delivery, build only (Appendix C, first test). The spec sets the job's lease live for 10 minutes, replays `runWork({ kind: "build", jobId })` (`src/work/index.ts:31,57–58`), and requires `status`, `progress`, `report` (with `leaseToken`) and the `model_call` count to be unchanged. Not run: chapter replay (`waitForChapter` polls for up to 4 minutes, `src/story/play.ts:220`, longer than the 60 s test timeout) and candidate replay (its retry loop at `src/work/index.ts:66–70` is unverified). The stale-writer fence has no local proof.
- **Q5 [local-proof]** Acknowledgement is not success: build errors are logged and swallowed (`src/work/index.ts:58`). Judge from rows (R5, R8), not status.

## 6. Browser checks (after restore; app running under §4 step 15)

- **B1 [local-proof]** A signs in (password in `$DRILL_DIR/pw-a`) and opens `http://localhost:3000/e/$STORY`. The edition must show, with no console or network errors. Record the viewport.
- **B2 [local-proof]** B signs in and opens the same address: expect not found. This is not the withdrawal evidence; step 13 is.
- **B3 [local-proof]** A still sees the withdrawn S, by design (`src/publishing/visibility.ts:97`). Record it.
- **B4 [local-proof]** Never open `/settings` (provider key test) or `/worlds/reading/<jobId>` (resumes the build, Q1).
- **B5 [local-proof]** Picture read: `sbx curl -sS -o "$DRILL_DIR/read.webp" -w '%{http_code}\n' "http://localhost:3000/plates/$WORLD/$NAME"` must print `200`, and `shasum -a 256 "$DRILL_DIR/read.webp"` must equal the hash of `$DRILL_DIR/plates-rp/$WORLD/$NAME`. This is expected from code reading and was not run. Then `rm "$DRILL_DIR/plates-tgt/$WORLD/$NAME"` and repeat: `404`. Whether the page renders without the picture is unverified (DEPLOY §7).
- **B6 [local-proof]** Advance one choice: no browser path. Step 14 (Appendix C, second test) marks chapter 1 complete in SQL, calls `prepare(…, { models: false })` and `makeChoice(…, { models: false })`, as `tests/story-acts-flow.test.ts:94–98` does. No product seam.

## 7. Rollback and cleanup

- **C1 [local-proof]** No migration rollback on the target. To retry, restore into a new stamp.
- **C2 [local-proof]** Before any drop: `drill admin -- sh -c 'psql "$DATABASE_URL" -X -At -c "select current_database()"'` prints `postgres`; `docker ps --filter name=^ar-pg$` still shows the container; `$SRC` and `$TGT` match this run's `STAMP`.
- **C3 [local-proof]** Write the incident and target key lists, the lost keys and the decrypt results. Only then drop.
- **C4 [local-proof]** Drop from `postgres`: `drop database if exists $SRC; drop database if exists $TGT;`. Then `rm -rf "$DRILL_DIR" "$WT/.data/drill" "$WT/tests/drill-target.test.ts"`. Never remove anything under the owner's checkout.
- **C5 [local-proof]** Stop the app. Leave `ar-pg` running (it is the shared throwaway). Confirm no `drill_` database from this run remains.
- **C6 [cloud-only]** Code rollback is `npx wrangler rollback`. It changes code only; not run.

## 8. Cloud-only (E6; owner authority; none run)

- Neon point-in-time branch and its read-only checks (DEPLOY §4). No independent snapshot (§1).
- R2 `ifstori-plates`: restore and versioning unverified. `story-art/v<n>/` keys are kept.
- Queue pause, resume, purge, backlog and in-flight state (Q3). Hyperdrive `update` and escrow of the original string. Route attachment (DEPLOY §7).
- Weekly retention cron `0 7 * * mon` (`wrangler.jsonc:40`): locally proven only as a function call (step 12).
- Never run `npm run cloud:copy` for a restore: it truncates the target.

## 9. Missing controls and discrepancies

- **M1** Egress: host processes are sandboxed (I5, proven once with an inline profile). Unverified: the `-f` form, the `docker` socket, and container-local `pg_dump` and `pg_restore` auth. **Container egress is not blocked** (§3; the lead's decision). G0–G2 are the only control on what the database can reach. `eoo` is a superuser (`rolsuper = t`), so it could install `dblink`, `file_fdw` or `postgres_fdw`, which `pg_available_extensions` lists on `ar-pg`; `http`, `pg_net`, `pg_cron`, `plpython3u`, `plperlu` and `pltclu` are not listed. The drill scripts install nothing; G1 and G2 catch any such object that a dump or the target carries. DEPLOY has no egress method.
- **M2** RULES.md line 20's `env -u` list omits `LLM_PRIMARY_API_KEY`, `LLM_*_BASE_URL`, `LLM_*_NAME`, model and reasoning overrides, `KEY_ENCRYPTION_KEY`, `WORK_SECRET`, `BETTER_AUTH_SECRET`, `MAIL_FROM` and `GOOGLE_CLIENT_*`. This drill is not affected (`env -i`); the test rule is.
- **M3** Port split: resolved for this drill (`ar-pg` 54511). `docker-compose.yml`, `db:up`, `cf:preview` and `wrangler.jsonc:32` still use 54391 and the shared `eoo` database. DEPLOY §3 and its wrapper are superseded by §1–§4.
- **M4** DEPLOY §7 wrapper defects are superseded here: no names file, `psql -X`, no context-dependent Docker, `VAR=value` refused, exact TOC filter with a count, per-run container paths, keys captured before cleanup. DEPLOY §7 stays open in DEPLOY.
- **M5** No local queue: `WORK` is absent and `/internal/work` answers 404 under `next dev` (`src/cloudflare/env.ts:44–50`). Build replay only (Q4).
- **M6** A reading-page poll resumes an interrupted build (`src/builder/job/index.ts:114–121`). Keep the page closed.
- **M7** Acknowledgement: build errors are swallowed (Q5). `wrangler.jsonc` has no dead-letter queue; `max_retries` 1, delay 0 (DEPLOY §1).
- **M8** `world_index_reservation` rows never expire (migration 0040; `src/llm/spend.ts:123–137`). `spend_reservation` counts for 30 minutes (`src/llm/spend.ts:115`). Owner decision.
- **M9** Retention: the local call `drill-ops retain` runs the function the Worker cron runs (`src/privacy/retention.ts:17`, `cloudflare/worker.ts:118`). The schedule is cloud-only.
- **M10** Seed gaps are filled by §2 (Appendix B and step 5). They live outside the repo in the git-ignored `.data/drill`. Whether chapter 1 has a row is unverified; Appendix C checks `numUpdatedRows = 1`.
- **M11** Withdrawal: a non-owner 404 in the browser is not the evidence. The check uses `storyAccess` (`src/publishing/visibility.ts:93–99`) with `removed_at`. A withdrawn story is not blocked from `makeChoice` (`src/story/store.ts` has no check), so step 14 may use S.
- **M12** Style: the verdict's `<place>.<style>.<version>.webp` is invalid for the legacy style (`files.ts:40`). §2 derives the name from `styleAt`. The explicit form is not exercised by this drill.
- **M13** Host `psql` and `pg_dump` are 14.13; the server is PG18. `pg_dump` and `pg_restore` run inside `ar-pg`. Host `psql` runs plain SQL only and may print a version warning on stderr.
- **M14** Unverified or accepted risks (as before): independent snapshot, R2 versioning and restore, master images, the single copy of `deploy.env` (DEPLOY §1).
- **M15** DEPLOY §3 step 10 browser checks were never run. §6 is the first definition, with no recorded result.

**Decisions for the lead:** (1) approve the untracked `.data/drill/` scripts and `tests/drill-target.test.ts`, which are test-only and live in the scratch worktree; (2) accept that the edition withdrawn for the access check is the same one the choice fixture advances.

## 10. Facts forwarded

- **E4:** signal predicates are R8 (builds, candidates, pool notices, chapter and act leases), R9 (reservation holds), R10 (`cost_usd is null` counts unpriced calls) and R11 (retention). Use the code's expiry predicates (Q2, Q4). Work and world_source reconciliation is R13 and R14.
- **E5:** run §3 I1–I5, then §4 steps 1–16. Stop if I3, I4, I5, I7 or I8 cannot be shown, or if G0, G1 or G2 prints anything other than its stated value. Replays and the choice call run only from `tests/drill-target.test.ts`. Chapter and candidate replays are not run.
- **E6:** cloud items are §8 only. Compare measured times and loss with §0.

## Appendix A — copied from DEPLOY.md

Copy `seed.ts` and `check-key.ts` verbatim from DEPLOY.md "Appendix: drill code" into `WT/.data/drill/`. Their imports resolve in the worktree: `fixtures/books/synthetic-small.txt`, `fixtures/stories/settlement.ts`, `tests/rights-fixture.ts` and `tests/shelf-fixture.ts` exist.

## Appendix B — `.data/drill/drill-ops.ts` (new; untracked)

```ts
import { createDb } from "@/src/db";
import { lockToLocalDatabase } from "@/src/db/local-only";
import { PUBLISHED } from "@/lib/published-looks";
import { applyEdits } from "@/src/world/edits";
import { styleAt, styleRef } from "@/src/plates/style";
import { applyPrivacyRetention } from "@/src/privacy/retention";
import { storyAccess, visibilityOf } from "@/src/publishing/visibility";

// argv: prior <world id> | style <world id> | retain | withdrawal <story id> <viewer id>. DATABASE_URL comes from the drill wrapper.
async function main() {
  const [command, ...args] = process.argv.slice(2);
  lockToLocalDatabase();
  const db = createDb();
  try {
    if (command === "prior") {
      await applyEdits(db, args[0], [{ kind: "look.set", look: Object.values(PUBLISHED)[1], source: "published" }], "drill");
      console.log("prior: one edit after the edition began");
    } else if (command === "style") {
      console.log(`style: ${styleRef(await styleAt(db, args[0]))}`);
    } else if (command === "retain") {
      console.log(JSON.stringify(await applyPrivacyRetention(db)));
    } else if (command === "withdrawal") {
      const row = await db
        .selectFrom("story")
        .innerJoin("world", "world.id", "story.world_id")
        .select(["story.reader_id", "story.visibility", "story.removed_at", "world.owner_id", "world.visibility as world_visibility", "world.removed_at as world_removed_at"])
        .where("story.id", "=", args[0])
        .executeTakeFirstOrThrow();
      const viewer = { readerId: args[1], isAdmin: false, linkKeys: [] };
      const world = { owner_id: row.owner_id, visibility: visibilityOf(row.world_visibility), share_key: null, removed_at: row.world_removed_at };
      const story = { reader_id: row.reader_id, visibility: visibilityOf(row.visibility), removed_at: row.removed_at };
      const withdrawn = storyAccess(viewer, story, world);
      const restored = storyAccess(viewer, { ...story, removed_at: null }, world);
      const pass = withdrawn === null && restored !== null;
      console.log(`${pass ? "PASS" : "FAIL"} withdrawn=${withdrawn} not-withdrawn=${restored}`);
      process.exitCode = pass ? 0 : 1;
    } else {
      throw new Error("unknown command");
    }
  } finally {
    await db.destroy();
  }
}

main().catch((error: unknown) => {
  console.log(`ERROR: ${error instanceof Error ? error.message : "failed"}`);
  process.exitCode = 1;
});
```

## Appendix C — `tests/drill-target.test.ts` (new; test-only, untracked)

```ts
import { readFileSync } from "node:fs";
import { sql } from "kysely";
import { expect, it } from "vitest";
import { createDb } from "@/src/db";
import { makeChoice, prepare } from "@/src/story/play";
import { runWork } from "@/src/work";

// Runs only against the drill target on ar-pg (DATABASE_URL from the drill wrapper).
const target = new URL(process.env.DATABASE_URL ?? "");
if (target.hostname !== "127.0.0.1" || target.port !== "54511" || !/^\/drill_tgt_\d+$/.test(target.pathname)) throw new Error("not the drill target");
const db = createDb();
const { storyId } = JSON.parse(readFileSync(".data/drill/record.json", "utf8")) as { storyId: string };
const modelCalls = async () => Number((await db.selectFrom("model_call").select(sql<string>`count(*)`.as("n")).executeTakeFirstOrThrow()).n);

it("replays a build under a live lease and changes nothing", async () => {
  const job = await db.selectFrom("build_job").select("id").executeTakeFirstOrThrow();
  await db.updateTable("build_job").set({ lease_until: sql`now() + interval '10 minutes'` }).where("id", "=", job.id).execute();
  const read = async () => ({ job: await db.selectFrom("build_job").select(["status", "progress", "report"]).where("id", "=", job.id).executeTakeFirstOrThrow(), calls: await modelCalls() });
  const before = await read();
  await runWork({ kind: "build", jobId: job.id });
  expect(await read()).toEqual(before);
});

it("advances one choice with no model call", async () => {
  const chapter = await db.updateTable("story_chapter").set({ complete: true, paragraphs: JSON.stringify(["She went on.", "The lane was dark."]) }).where("story_id", "=", storyId).where("number", "=", 1).where("branch", "=", "").executeTakeFirst();
  expect(Number(chapter?.numUpdatedRows)).toBe(1);
  const offered = await prepare(db, storyId, { models: false });
  const calls = await modelCalls();
  const next = await makeChoice(db, storyId, offered.offered[1][0].action, { models: false });
  expect(next.chapter).toBe(2);
  expect(await modelCalls()).toBe(calls);
});
```
