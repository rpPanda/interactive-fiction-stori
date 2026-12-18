import { sql } from "kysely";
import type { Db } from "@/src/db";
import { appURL, emailTransport, sendTextEmail } from "@/src/auth/mail";
import { roleOf } from "@/src/auth/roles";
import { safeNext } from "@/src/auth/safe-next";
import { storyWorldOpen } from "@/src/publishing/visibility";
import { ASK_PREFIX } from "./pool";
import { askStanding, askedOf, worldIsReady } from "./ask";

async function cancelPending(db: Db, id: string): Promise<void> {
  await db
    .updateTable("story_plan_pool")
    .set({ ready_notice: "cancelled" })
    .where("id", "=", id)
    .where("ready_notice", "=", "pending")
    .execute();
}

/** An address can cancel only its own outstanding consent; a claimed attempt is never recalled or repeated. */
export async function cancelAskedReadyNotice(db: Db, askKey: string, readerId: string): Promise<boolean> {
  const cancelled = await db
    .updateTable("story_plan_pool")
    .set({ ready_notice: "cancelled" })
    .where("begin_key", "=", `${ASK_PREFIX}${askKey}`)
    .where("reader_id", "=", readerId)
    .where("ready_notice", "=", "pending")
    .returning("id")
    .executeTakeFirst();
  return Boolean(cancelled);
}

/**
 * One durable attempt after the request opens. All checks happen in the transaction that claims the attempt;
 * the external mail call happens after commit and never causes story work to fail.
 */
export async function sendAskedReadyNotice(db: Db, askKey: string): Promise<void> {
  let claimed: { id: string; email: string } | undefined;
  try {
    claimed = await db.transaction().execute(async (trx) => {
      const pending = await sql<{
        id: string;
        world_id: string;
        reader_id: string | null;
        ready_notice_email: string | null;
      }>`
        select id, world_id, reader_id, ready_notice_email
        from story_plan_pool
        where begin_key = ${`${ASK_PREFIX}${askKey}`} and ready_notice = 'pending'
        for update
      `.execute(trx);
      const request = pending.rows[0];
      if (!request) return undefined;
      if (!request.reader_id || !request.ready_notice_email) {
        await cancelPending(trx, request.id);
        return undefined;
      }

      const accountResult = await sql<{
        email: string;
        email_verified: boolean;
        role: string;
      }>`
        select email, email_verified, role
        from auth_user
        where id = ${request.reader_id}
        for share
      `.execute(trx);
      const account = accountResult.rows[0];
      if (!account || account.email !== request.ready_notice_email || !account.email_verified) {
        await cancelPending(trx, request.id);
        return undefined;
      }

      const worldLock = await sql<{ id: string }>`
        select id from world where id = ${request.world_id} for share
      `.execute(trx);
      if (!worldLock.rows.length) {
        await cancelPending(trx, request.id);
        return undefined;
      }

      const standing = await askStanding(trx, askKey, request.reader_id);
      if (!standing || standing.row.id !== request.id) {
        await cancelPending(trx, request.id);
        return undefined;
      }
      if ((await askedOf(trx, standing.row)).status !== "ready") return undefined;
      if (
        !(await worldIsReady(trx, request.world_id)) ||
        !storyWorldOpen(
          { readerId: request.reader_id, isAdmin: roleOf(account.role) === "superadmin", linkKeys: [] },
          standing.world,
        )
      ) {
        await cancelPending(trx, request.id);
        return undefined;
      }

      const attempt = await trx
        .updateTable("story_plan_pool")
        .set({ ready_notice: "attempting" })
        .where("id", "=", request.id)
        .where("reader_id", "=", request.reader_id)
        .where("ready_notice", "=", "pending")
        .returning("id")
        .executeTakeFirst();
      return attempt ? { id: request.id, email: request.ready_notice_email } : undefined;
    });
  } catch {
    return;
  }
  if (!claimed) return;

  const transport = emailTransport();
  const link = appURL("/sign-in");
  let sent = false;
  if (transport && link) {
    link.searchParams.set("next", safeNext("/books"));
    sent = await sendTextEmail(
      transport,
      claimed.email,
      "A story is ready for you",
      `A story you asked for is ready. Open ifstori in the browser where you asked for it: ${link}`,
    );
  }

  try {
    await db
      .updateTable("story_plan_pool")
      .set({ ready_notice: sent ? "sent" : "failed" })
      .where("id", "=", claimed.id)
      .where("ready_notice", "=", "attempting")
      .execute();
  } catch {
    // The attempt was already claimed. Leaving it as "attempting" is safer than sending again.
  }
}
