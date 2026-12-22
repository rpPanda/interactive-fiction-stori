import { randomUUID } from "node:crypto";
import pg from "pg";
import { sql } from "kysely";
import { parseArgs } from "node:util";
import { createDb, DEFAULT_DATABASE_URL, type Db } from "@/src/db";
import { assertLocalDatabase } from "@/src/db/local-only";

export type DeleteTargetDecision =
  | { ok: true; target: string }
  | { ok: false; target: string | null; message: string };

export type AccountErasureResult = "deleted" | "missing" | "superadmin" | "authored-content" | "shared-reader-data";

const HOST_USAGE = "A non-local database requires --confirm-host with its exact host.";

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
  try {
    assertLocalDatabase(url, env.CLOUD_DATABASE_URL ?? "", { env });
    return true;
  } catch {
    return false;
  }
}

/** Erases one account in a repeatable transaction. No identifiers or retained text leave the database. */
export async function eraseAccount(db: Db, rawEmail: string): Promise<AccountErasureResult> {
  const email = rawEmail.trim().toLowerCase();
  if (!email) throw new Error("An account email is required.");
  const ledgerMarker = `erased-${randomUUID()}`;

  return db.transaction().execute(async (trx) => {
    await sql`set transaction isolation level repeatable read`.execute(trx);
    const user = await trx
      .selectFrom("auth_user")
      .select(["id", "email", "role"])
      .where(sql<string>`lower(email)`, "=", email)
      .forUpdate()
      .executeTakeFirst();
    if (!user) return "missing";
    if (user.role === "superadmin") return "superadmin";

    const [ownedWork, ownedWorld] = await Promise.all([
      trx.selectFrom("work").select("id").where("owner_id", "=", user.id).executeTakeFirst(),
      trx.selectFrom("world").select("id").where("owner_id", "=", user.id).executeTakeFirst(),
    ]);
    const authoredStory = await trx
      .selectFrom("author_story")
      .select("id")
      .where("author_id", "=", user.id)
      .executeTakeFirst();
    if (ownedWork || ownedWorld || authoredStory) return "authored-content";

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
    if (foreignStory) return "shared-reader-data";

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
          from story_plan_pool p
          where p.reader_id is distinct from ${user.id}
            and (
              p.story_id in (select id from story where reader_id = ${user.id})
              or p.reader_world_id in (select id from reader_world where reader_id = ${user.id})
              or p.plan_world_id in (select id from reader_world where reader_id = ${user.id})
            )
        )
        or exists (
          select 1
          from author_story a
          where a.author_id is distinct from ${user.id}
            and a.story_id in (select id from story where reader_id = ${user.id})
        ) as linked
    `.execute(trx);
    if (sharedReaderReferences.rows[0].linked) return "shared-reader-data";

    await sql`
      update story_plan_pool
      set ready_notice = case when ready_notice in ('pending', 'attempting') then 'cancelled' else ready_notice end,
          ready_notice_email = null
      where reader_id = ${user.id} or lower(ready_notice_email) = ${email}
    `.execute(trx);

    await sql`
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
    await trx
      .updateTable("build_job")
      .set({
        key_owner: sql`case when key_owner = ${user.id} then ${ledgerMarker} else key_owner end`,
        reader_id: sql`case when reader_id = ${user.id} then ${ledgerMarker} else reader_id end`,
      })
      .where((eb) => eb.or([eb("key_owner", "=", user.id), eb("reader_id", "=", user.id)]))
      .execute();
    await trx
      .updateTable("story")
      .set({
        key_owner: sql`case when key_owner = ${user.id} then ${ledgerMarker} else key_owner end`,
        removed_by: sql`case when removed_by = ${user.id} then 'erased-' || gen_random_uuid()::text else removed_by end`,
      })
      .where((eb) => eb.or([eb("key_owner", "=", user.id), eb("removed_by", "=", user.id)]))
      .execute();
    await trx
      .updateTable("story_plan_pool")
      .set({
        key_owner: sql`case when key_owner = ${user.id} then ${ledgerMarker} else key_owner end`,
      })
      .where("key_owner", "=", user.id)
      .execute();

    await sql`
      update work
      set rights_confirmed_by = 'erased-' || gen_random_uuid()::text
      where rights_confirmed_by = ${user.id}
    `.execute(trx);
    await sql`
      update moderation_action
      set actor_id = case when actor_id = ${user.id} then 'erased-' || gen_random_uuid()::text else actor_id end,
          story_id = null
      where actor_id = ${user.id}
         or story_id in (select id from story where reader_id = ${user.id})
    `.execute(trx);
    await sql`
      update report
      set reporter_id = case when reporter_id = ${user.id} then 'erased-' || gen_random_uuid()::text else reporter_id end,
          resolved_by = case when resolved_by = ${user.id} then 'erased-' || gen_random_uuid()::text else resolved_by end,
          note = null
      where reporter_id = ${user.id}
         or resolved_by = ${user.id}
         or story_id in (select id from story where reader_id = ${user.id})
    `.execute(trx);
    await sql`
      update report r
      set world_id = s.world_id,
          story_id = null,
          note = null
      from story s
      where r.story_id = s.id and s.reader_id = ${user.id}
    `.execute(trx);
    await sql`
      update world
      set removed_by = 'erased-' || gen_random_uuid()::text
      where removed_by = ${user.id}
    `.execute(trx);
    await sql`
      update author_invite
      set revoked_at = coalesce(revoked_at, now())
      where created_by = ${user.id} and used_at is null
    `.execute(trx);
    await sql`
      update author_invite
      set created_by = case when created_by = ${user.id} then 'erased-' || gen_random_uuid()::text else created_by end,
          used_by = case when used_by = ${user.id} then 'erased-' || gen_random_uuid()::text else used_by end
      where created_by = ${user.id} or used_by = ${user.id}
    `.execute(trx);
    await sql`
      delete from author_invite
      where lower(email) = ${email} and used_at is null
    `.execute(trx);
    await sql`
      update author_invite
      set email = 'erased-' || gen_random_uuid()::text
      where lower(email) = ${email} and used_at is not null
    `.execute(trx);

    await trx.deleteFrom("reader_store").where("user_id", "=", user.id).execute();
    await trx.deleteFrom("reader_key").where("reader_id", "=", user.id).execute();
    await trx.deleteFrom("spend_reservation").where("reader_id", "=", user.id).execute();
    await trx.deleteFrom("story_plan_pool").where("reader_id", "=", user.id).execute();
    await trx
      .deleteFrom("auth_verification")
      .where((eb) =>
        eb.or([
          eb(sql<string>`lower(identifier)`, "=", email),
          eb(sql<string>`lower(identifier)`, "=", sql<string>`'reset-password:' || ${email}`),
        ]),
      )
      .execute();
    await trx.deleteFrom("auth_session").where("user_id", "=", user.id).execute();
    await trx.deleteFrom("auth_account").where("user_id", "=", user.id).execute();

    await sql`alter table story_operation disable trigger story_operation_append_only`.execute(trx);
    await sql`alter table reader_world_operation disable trigger reader_world_operation_append_only`.execute(trx);
    try {
      await trx.deleteFrom("story").where("reader_id", "=", user.id).execute();
      await trx
        .updateTable("reader_world")
        .set({ parent_id: null })
        .where("reader_id", "!=", user.id)
        .where("parent_id", "in", trx.selectFrom("reader_world").select("id").where("reader_id", "=", user.id))
        .execute();
      await trx.deleteFrom("reader_world").where("reader_id", "=", user.id).execute();
    } finally {
      await sql`alter table reader_world_operation enable trigger reader_world_operation_append_only`.execute(trx);
      await sql`alter table story_operation enable trigger story_operation_append_only`.execute(trx);
    }

    await trx.deleteFrom("auth_user").where("id", "=", user.id).execute();
    return "deleted";
  });
}

async function main() {
  const { values } = parseArgs({
    options: {
      email: { type: "string" },
      "confirm-host": { type: "string" },
    },
    allowPositionals: false,
  });
  const email = values.email?.trim();
  if (!email) throw new Error("Pass --email <address>.");

  const url = process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL;
  const args = values["confirm-host"] ? ["--confirm-host", values["confirm-host"]] : [];
  const decision = deleteTarget(url, args);
  if (!decision.ok) throw new Error(decision.message);

  const db = createDb(url);
  try {
    const result = await eraseAccount(db, email);
    if (result === "deleted") console.log("Account deletion completed.");
    else if (result === "missing") console.log("No matching account was found.");
    else {
      const messages: Record<Exclude<AccountErasureResult, "deleted" | "missing">, string> = {
        superadmin: "The superadmin account cannot be deleted.",
        "authored-content": "Account is linked to authored work, worlds, or story requests; deletion stopped.",
        "shared-reader-data": "Reader data is linked to another account; deletion stopped.",
      };
      console.error(messages[result]);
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
