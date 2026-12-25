import { randomUUID } from "node:crypto";
import pg from "pg";
import { sql } from "kysely";
import { parseArgs } from "node:util";
import { createDb, DEFAULT_DATABASE_URL, type Db } from "@/src/db";
import { assertLocalDatabase } from "@/src/db/local-only";
import { purgeQueuedMemoryArtFiles } from "@/src/art/memory-store";

export type DeleteTargetDecision =
  | { ok: true; target: string }
  | { ok: false; target: string | null; message: string };

export type AccountErasureResult = "deleted" | "missing" | "superadmin" | "authored-content" | "shared-reader-data" | "active-build";

export interface AccountErasureReport {
  status: AccountErasureResult;
  tableCounts?: Record<string, number>;
  guestEditionWorlds?: number;
  publishedEditions?: number;
  memoryArtCleanupQueued?: number;
  memoryArtCleanupFailures?: number;
}

const HOST_USAGE = "This database target requires --confirm-host with its exact host.";

class DryRunRollback extends Error {
  constructor(readonly report: AccountErasureReport) {
    super("Account erasure dry run.");
  }
}

type AffectedCount = { numAffectedRows?: bigint; numDeletedRows?: bigint; numUpdatedRows?: bigint };

function affectedRows(result: AffectedCount | AffectedCount[]): number {
  const rows = Array.isArray(result) ? result : [result];
  return rows.reduce((total, row) => total + Number(row.numAffectedRows ?? row.numDeletedRows ?? row.numUpdatedRows ?? BigInt(0)), 0);
}

function addCount(counts: Record<string, number>, table: string, amount: number) {
  counts[table] = (counts[table] ?? 0) + amount;
}

function recordCount(counts: Record<string, number>, table: string, result: AffectedCount | AffectedCount[]) {
  addCount(counts, table, affectedRows(result));
}

/** Parses and guards the target without connecting. Non-local targets always need an exact host confirmation. */
export function deleteTarget(url: string, args: string[], env: Record<string, string | undefined> = process.env): DeleteTargetDecision {
  const endpoint = endpointOf(url);
  if (!endpoint) return { ok: false, target: null, message: "DATABASE_URL must be a complete postgres URL." };
  const target = `${endpoint.host}:${endpoint.port}/${endpoint.database}`;
  if (["PGHOST", "PGHOSTADDR", "PGPORT", "PGSERVICE", "PGSERVICEFILE"].some((name) => env[name])) {
    return { ok: false, target, message: "Database endpoint overrides in the environment are not allowed." };
  }
  const confirmed = confirmedHost(args);
  if (confirmed === undefined) return { ok: false, target, message: HOST_USAGE };
  if (confirmed !== null && confirmed !== endpoint.host) return { ok: false, target, message: "--confirm-host does not match the target host." };
  if (confirmed === null && !isLocal(url, env)) return { ok: false, target, message: HOST_USAGE };
  return { ok: true, target };
}

function confirmedHost(args: string[]): string | null | undefined {
  if (args.length === 0) return null;
  return args.length === 2 && args[0] === "--confirm-host" && args[1] !== "" ? args[1] : undefined;
}

function endpointOf(url: string): { host: string; port: number; database: string } | null {
  if (!/^postgres(ql)?:\/\//i.test(url)) return null;
  try {
    const parsed = new URL(url);
    if (
      !parsed.hostname ||
      !parsed.username ||
      !parsed.password ||
      !parsed.port ||
      !parsed.pathname.slice(1) ||
      ["host", "hostaddr", "port", "service"].some((key) => parsed.searchParams.has(key))
    ) {
      return null;
    }
    const client = new pg.Client({ connectionString: url });
    const host = String(client.host);
    if (host.includes(",")) return null;
    return { host, port: Number(client.port), database: String(client.database) };
  } catch {
    return null;
  }
}

function isLocal(url: string, env: Record<string, string | undefined>): boolean {
  if (!env.CLOUD_DATABASE_URL) return false;
  try {
    assertLocalDatabase(url, env.CLOUD_DATABASE_URL, { env });
    return true;
  } catch {
    return false;
  }
}

/** Immediate file deletion is safe only for the unconfirmed default local target, never an explicitly selected URL. */
export function mayPurgeMemoryArt(url: string, args: string[], env: Record<string, string | undefined> = process.env): boolean {
  if (confirmedHost(args) !== null) return false;
  if (url !== DEFAULT_DATABASE_URL || (env.DATABASE_URL !== undefined && env.DATABASE_URL !== DEFAULT_DATABASE_URL)) return false;
  try {
    assertLocalDatabase(url, env.CLOUD_DATABASE_URL ?? "", { env });
    return true;
  } catch {
    return false;
  }
}

/** Erases one account transactionally. Dry runs execute the same writes and then roll them all back. */
export async function eraseAccount(
  db: Db,
  rawEmail: string,
  options: { dryRun?: boolean; purgeMemoryArt?: boolean } = {},
): Promise<AccountErasureReport> {
  const email = rawEmail.trim().toLowerCase();
  if (!email) throw new Error("An account email is required.");
  const ledgerMarker = `erased-${randomUUID()}`;
  const cleanupBatch = randomUUID();

  try {
    const report = await db.transaction().execute(async (trx): Promise<AccountErasureReport> => {
      await sql`set transaction isolation level repeatable read`.execute(trx);
      await sql`set local lock_timeout = '3s'`.execute(trx);
      const user = await trx
        .selectFrom("auth_user")
        .select(["id", "email", "role"])
        .where(sql<string>`lower(email)`, "=", email)
        .forUpdate()
        .executeTakeFirst();
      if (!user) return { status: "missing" };
      if (user.role === "superadmin") return { status: "superadmin" };

      const [ownedWork, ownedWorld] = await Promise.all([
        trx.selectFrom("work").select("id").where("owner_id", "=", user.id).executeTakeFirst(),
        trx.selectFrom("world").select("id").where("owner_id", "=", user.id).executeTakeFirst(),
      ]);
      const authoredStory = await trx.selectFrom("author_story").select("id").where("author_id", "=", user.id).executeTakeFirst();
      if (ownedWork || ownedWorld || authoredStory) return { status: "authored-content" };

      const activeBuild = await trx
        .selectFrom("build_job")
        .select("id")
        .where("status", "in", ["queued", "running"])
        .where((eb) => eb.or([eb("key_owner", "=", user.id), eb("reader_id", "=", user.id)]))
        .executeTakeFirst();
      if (activeBuild) return { status: "active-build" };

      const foreignStory = await trx
        .selectFrom("reader_world as rw")
        .innerJoin("story as s", (join) =>
          join.on((eb) =>
            eb.or([
              eb("s.reader_world_id", "=", eb.ref("rw.id")),
              eb("s.read_world_id", "=", eb.ref("rw.id")),
            ]),
          ),
        )
        .select("s.id")
        .where("rw.reader_id", "=", user.id)
        .where((eb) => eb.or([eb("s.reader_id", "is", null), eb("s.reader_id", "!=", user.id)]))
        .executeTakeFirst();
      if (foreignStory) return { status: "shared-reader-data" };

      // A title begin leaves one readerless `{copyOf}` marker for its story; only that row may be exempted.
      const sharedReaderReferences = await sql<{ linked: boolean }>`
        select
          exists (
            select 1
            from reader_world_operation op
            join reader_world rw on rw.id = op.reader_world_id
            join story s on s.id = op.story_id
            where s.reader_id = ${user.id}
              and rw.reader_id <> ${user.id}
          )
          or exists (
            select 1
            from reader_world child
            where child.reader_id <> ${user.id}
              and child.parent_id in (select id from reader_world where reader_id = ${user.id})
          )
          or exists (
            select 1
            from story_plan_pool p
            where p.reader_id is distinct from ${user.id}
              and (
                p.reader_world_id in (select id from reader_world where reader_id = ${user.id})
                or p.plan_world_id in (select id from reader_world where reader_id = ${user.id})
                or (
                  p.story_id in (select id from story where reader_id = ${user.id})
                  and not (
                    p.reader_id is null
                    and p.reader_world_id is null
                    and p.plan_world_id is null
                    and p.taken_at is not null
                    and p.begin_key is not null
                    and jsonb_typeof(p.plan->'copyOf') = 'string'
                    and p.plan = jsonb_build_object('copyOf', p.plan->>'copyOf')
                  )
                )
              )
          )
          or exists (
            select 1
            from author_story a
            where a.author_id is distinct from ${user.id}
              and (
                a.story_id in (select id from story where reader_id = ${user.id})
                or a.pool_id in (
                  select p.id
                  from story_plan_pool p
                  where p.reader_id = ${user.id}
                    or p.story_id in (select id from story where reader_id = ${user.id})
                    or p.reader_world_id in (select id from reader_world where reader_id = ${user.id})
                    or p.plan_world_id in (select id from reader_world where reader_id = ${user.id})
                )
              )
          ) as linked
      `.execute(trx);
      if (sharedReaderReferences.rows[0].linked) return { status: "shared-reader-data" };

      const deletedRows = await sql<{
        story: string;
        reader_world: string;
        story_operation: string;
        reader_world_operation: string;
        reading_milestone: string;
        story_act_plan: string;
        story_chapter: string;
        story_fact_embedding: string;
        story_grade: string;
        story_plan_pool: string;
      }>`
        select
          (select count(*) from story where reader_id = ${user.id})::text as story,
          (select count(*) from reader_world where reader_id = ${user.id})::text as reader_world,
          (select count(*) from story_operation where story_id in (select id from story where reader_id = ${user.id}))::text as story_operation,
          (select count(*) from reader_world_operation where reader_world_id in (select id from reader_world where reader_id = ${user.id}) or story_id in (select id from story where reader_id = ${user.id}))::text as reader_world_operation,
          (select count(*) from reading_milestone where story_id in (select id from story where reader_id = ${user.id}))::text as reading_milestone,
          (select count(*) from story_act_plan where story_id in (select id from story where reader_id = ${user.id}))::text as story_act_plan,
          (select count(*) from story_chapter where story_id in (select id from story where reader_id = ${user.id}))::text as story_chapter,
          (select count(*) from story_fact_embedding where story_id in (select id from story where reader_id = ${user.id}))::text as story_fact_embedding,
          (select count(*) from story_grade where story_id in (select id from story where reader_id = ${user.id}))::text as story_grade,
          (select count(*) from story_plan_pool where reader_id = ${user.id}
            or story_id in (select id from story where reader_id = ${user.id})
            or reader_world_id in (select id from reader_world where reader_id = ${user.id})
            or plan_world_id in (select id from reader_world where reader_id = ${user.id}))::text as story_plan_pool
      `.execute(trx);
      const guestEditionWorlds = Number(
        (
          await trx
            .selectFrom("world_source")
            .innerJoin("work", "work.id", "world_source.work_id")
            .select(sql<number>`count(distinct world_source.world_id)`.as("count"))
            .where("work.rights_confirmed_by", "=", user.id)
            .executeTakeFirstOrThrow()
        ).count,
      );
      const publishedEditions = Number(
        (
          await trx
            .selectFrom("story")
            .select(sql<number>`count(*)`.as("count"))
            .where("reader_id", "=", user.id)
            .where("published_at", "is not", null)
            .executeTakeFirstOrThrow()
        ).count,
      );
      const counts: Record<string, number> = Object.fromEntries(
        Object.entries(deletedRows.rows[0]).map(([table, count]) => [table, Number(count)]),
      );

      const poolUpdate = await sql`
        update story_plan_pool
        set ready_notice = case
              when lower(ready_notice_email) = ${email} and ready_notice in ('pending', 'attempting') then 'cancelled'
              else ready_notice
            end,
            ready_notice_email = case when lower(ready_notice_email) = ${email} then null else ready_notice_email end,
            key_owner = case when key_owner = ${user.id} then ${ledgerMarker} else key_owner end
        where reader_id is distinct from ${user.id}
          and (lower(ready_notice_email) = ${email} or key_owner = ${user.id})
      `.execute(trx);
      recordCount(counts, "story_plan_pool", poolUpdate);

      const modelCallUpdate = await sql`
        update model_call
        set request = '{}'::jsonb,
            raw_output = null,
            parsed = null,
            key_owner = case when key_owner = ${user.id} then ${ledgerMarker} else key_owner end,
            reader_id = case when reader_id = ${user.id} then ${ledgerMarker} else reader_id end,
            unit = null,
            run_id = null
        where key_owner = ${user.id}
           or reader_id = ${user.id}
           or exists (
             select 1
             from story s
             where s.reader_id = ${user.id}
               and model_call.unit is not null
               and position(s.id::text in model_call.unit) > 0
           )
      `.execute(trx);
      recordCount(counts, "model_call", modelCallUpdate);

      const buildJobUpdate = await trx
        .updateTable("build_job")
        .set({
          key_owner: sql`case when key_owner = ${user.id} then ${ledgerMarker} else key_owner end`,
          reader_id: sql`case when reader_id = ${user.id} then ${ledgerMarker} else reader_id end`,
        })
        .where((eb) => eb.or([eb("key_owner", "=", user.id), eb("reader_id", "=", user.id)]))
        .execute();
      recordCount(counts, "build_job", buildJobUpdate);

      const storyUpdate = await sql`
        update story
        set key_owner = case when key_owner = ${user.id} then ${ledgerMarker} else key_owner end,
            removed_by = case when removed_by = ${user.id} then 'erased-' || gen_random_uuid()::text else removed_by end
        where reader_id is distinct from ${user.id}
          and (key_owner = ${user.id} or removed_by = ${user.id})
      `.execute(trx);
      recordCount(counts, "story", storyUpdate);

      const workUpdate = await sql`
        update work
        set rights_confirmed_by = 'erased-' || gen_random_uuid()::text
        where rights_confirmed_by = ${user.id}
      `.execute(trx);
      recordCount(counts, "work", workUpdate);
      const consentUpdate = await sql`
        update work_embedding_consent
        set granted_by = case when granted_by = ${user.id} then 'erased-' || gen_random_uuid()::text else granted_by end,
            revoked_by = case when revoked_by = ${user.id} then 'erased-' || gen_random_uuid()::text else revoked_by end
        where granted_by = ${user.id} or revoked_by = ${user.id}
      `.execute(trx);
      recordCount(counts, "work_embedding_consent", consentUpdate);

      const moderationUpdate = await sql`
        update moderation_action
        set actor_id = case when actor_id = ${user.id} then 'erased-' || gen_random_uuid()::text else actor_id end,
            story_id = null
        where actor_id = ${user.id}
           or story_id in (select id from story where reader_id = ${user.id})
      `.execute(trx);
      recordCount(counts, "moderation_action", moderationUpdate);
      const reportUpdate = await sql`
        update report r
        set reporter_id = case when r.reporter_id = ${user.id} then 'erased-' || gen_random_uuid()::text else r.reporter_id end,
            resolved_by = case when r.resolved_by = ${user.id} then 'erased-' || gen_random_uuid()::text else r.resolved_by end,
            world_id = case
              when r.story_id in (select id from story where reader_id = ${user.id})
                then (select s.world_id from story s where s.id = r.story_id)
              else r.world_id
            end,
            story_id = case when r.story_id in (select id from story where reader_id = ${user.id}) then null else r.story_id end,
            note = null
        where r.reporter_id = ${user.id}
           or r.resolved_by = ${user.id}
           or r.story_id in (select id from story where reader_id = ${user.id})
      `.execute(trx);
      recordCount(counts, "report", reportUpdate);
      const worldUpdate = await sql`
        update world
        set removed_by = 'erased-' || gen_random_uuid()::text
        where removed_by = ${user.id}
      `.execute(trx);
      recordCount(counts, "world", worldUpdate);
      const inviteUpdate = await sql`
        update author_invite
        set revoked_at = case
              when used_at is null and (created_by = ${user.id} or lower(email) = ${email}) then coalesce(revoked_at, now())
              else revoked_at
            end,
            created_by = case when created_by = ${user.id} then 'erased-' || gen_random_uuid()::text else created_by end,
            used_by = case when used_by = ${user.id} then 'erased-' || gen_random_uuid()::text else used_by end,
            email = case when lower(email) = ${email} then 'erased-' || gen_random_uuid()::text else email end
        where created_by = ${user.id} or used_by = ${user.id} or lower(email) = ${email}
      `.execute(trx);
      recordCount(counts, "author_invite", inviteUpdate);

      recordCount(counts, "reader_store", await trx.deleteFrom("reader_store").where("user_id", "=", user.id).execute());
      recordCount(counts, "reader_key", await trx.deleteFrom("reader_key").where("reader_id", "=", user.id).execute());
      recordCount(counts, "spend_reservation", await trx.deleteFrom("spend_reservation").where("reader_id", "=", user.id).execute());
      await sql`
        delete from story_plan_pool
        where reader_id = ${user.id}
           or story_id in (select id from story where reader_id = ${user.id})
           or reader_world_id in (select id from reader_world where reader_id = ${user.id})
           or plan_world_id in (select id from reader_world where reader_id = ${user.id})
      `.execute(trx);
      recordCount(
        counts,
        "auth_verification",
        await trx
          .deleteFrom("auth_verification")
          .where((eb) =>
            eb.or([
              eb(sql<string>`lower(identifier)`, "=", email),
              eb(sql<string>`lower(identifier)`, "=", sql<string>`'reset-password:' || ${email}`),
              eb("identifier", "=", `ifstori-email-verification:${user.id}`),
            ]),
          )
          .execute(),
      );
      recordCount(counts, "auth_rate_limit", await trx.deleteFrom("auth_rate_limit").where("key", "=", `ifstori:email-verification:${user.id}`).execute());
      recordCount(counts, "auth_session", await trx.deleteFrom("auth_session").where("user_id", "=", user.id).execute());
      recordCount(counts, "auth_account", await trx.deleteFrom("auth_account").where("user_id", "=", user.id).execute());
      await sql`select set_config('eoo.memory_art_cleanup_batch', ${cleanupBatch}, true)`.execute(trx);
      await trx.deleteFrom("story").where("reader_id", "=", user.id).execute();
      await trx.deleteFrom("reader_world").where("reader_id", "=", user.id).execute();
      recordCount(counts, "auth_user", await trx.deleteFrom("auth_user").where("id", "=", user.id).execute());

      const report: AccountErasureReport = { status: "deleted", tableCounts: counts, guestEditionWorlds, publishedEditions };
      if (options.dryRun) throw new DryRunRollback(report);
      return report;
    });
    if (report.status !== "deleted" || options.dryRun) return report;
    let cleanupFailures = 0;
    if (options.purgeMemoryArt) {
      const cleanup = await purgeQueuedMemoryArtFiles(db, undefined, cleanupBatch);
      cleanupFailures = cleanup.failed;
    }
    const queued = await sql<{ count: string }>`
      select count(*)::text as count
      from story_memory_art_cleanup
      where cleanup_batch = ${cleanupBatch}::uuid
    `.execute(db);
    return {
      ...report,
      memoryArtCleanupQueued: Number(queued.rows[0].count),
      ...(options.purgeMemoryArt ? { memoryArtCleanupFailures: cleanupFailures } : {}),
    };
  } catch (error) {
    if (error instanceof DryRunRollback) return error.report;
    throw error;
  }
}

async function main() {
  let values: { email?: string; "confirm-host"?: string; "dry-run"?: boolean };
  try {
    values = parseArgs({
      options: {
        email: { type: "string" },
        "confirm-host": { type: "string" },
        "dry-run": { type: "boolean" },
      },
      allowPositionals: false,
    }).values as typeof values;
  } catch {
    console.error("Invalid arguments; use --email <address>, optional --confirm-host <exact-host>, and optional --dry-run.");
    process.exitCode = 2;
    return;
  }
  const email = values.email?.trim();
  if (!email) {
    console.error("Pass --email <address>.");
    process.exitCode = 2;
    return;
  }

  const url = process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL;
  const args = values["confirm-host"] !== undefined ? ["--confirm-host", values["confirm-host"]] : [];
  const decision = deleteTarget(url, args);
  if (!decision.ok) {
    console.error(decision.message);
    process.exitCode = 1;
    return;
  }

  const db = createDb(url);
  try {
    const dryRun = values["dry-run"] ?? false;
    const report = await eraseAccount(db, email, { dryRun, purgeMemoryArt: mayPurgeMemoryArt(url, args, process.env) });
    if (report.status === "deleted") {
      const consent = report.guestEditionWorlds ?? 0;
      const editions = report.publishedEditions ?? 0;
      const tense = dryRun ? "would invalidate" : "invalidated";
      const remove = dryRun ? "would remove" : "removed";
      console.warn(`Warning: erasure ${tense} guest-edition consent in ${consent} world(s).`);
      console.warn(`Warning: erasure ${remove} ${editions} published edition(s).`);
      if (dryRun) {
        console.log("Dry run rolled back; no changes were committed.");
        for (const [table, count] of Object.entries(report.tableCounts ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
          console.log(`${table}: ${count}`);
        }
      } else {
        console.log("Account deletion completed.");
        if (report.memoryArtCleanupQueued) {
          console.warn(`${report.memoryArtCleanupQueued} private memory art file pair(s) remain queued for Worker recovery.`);
        }
        if (report.memoryArtCleanupFailures) {
          console.warn(`${report.memoryArtCleanupFailures} private memory art file pair(s) could not be deleted locally and remain queued for Worker recovery.`);
        }
      }
    } else if (report.status === "missing") console.log("No matching account was found.");
    else {
      const messages: Record<Exclude<AccountErasureResult, "deleted" | "missing">, string> = {
        superadmin: "The superadmin account cannot be deleted.",
        "authored-content": "Account is linked to authored work, worlds, or story requests; deletion stopped.",
        "shared-reader-data": "Reader data is linked to another account; deletion stopped.",
        "active-build": "Account has queued or running build jobs; deletion stopped.",
      };
      console.error(messages[report.status]);
      process.exitCode = 1;
    }
  } finally {
    await db.destroy();
  }
}

if (process.argv[1]?.endsWith("delete-account.ts")) {
  main().catch(() => {
    console.error("Account deletion failed; details were withheld.");
    process.exitCode = 1;
  });
}
