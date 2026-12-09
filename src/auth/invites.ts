// Invitations to become an author. The superadmin enters an address and gets a one-use link, good for 7 days, that they send
// themselves (nothing is emailed). Only a signed-in account with that address can accept it, so a new person signs up through
// the link and an existing reader signs in; either becomes an author. Only the token's SHA-256 is stored. Server code only.
import { sql, type Selectable, type Transaction } from "kysely";
import type { Db } from "@/src/db";
import type { AuthorInvite, DB } from "@/src/db/types";
import { roleOf } from "./roles";

export const INVITE_DAYS = 7;
export const INVITE_PATH = "/invite/";

export type InviteStatus = "pending" | "used" | "expired" | "revoked";

type Row = Selectable<AuthorInvite>;

export const inviteStatus = (row: Pick<Row, "used_at" | "revoked_at" | "expires_at">, now = new Date()): InviteStatus =>
  row.used_at ? "used" : row.revoked_at ? "revoked" : row.expires_at <= now ? "expired" : "pending";

const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");

export async function hashToken(token: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));
}

/** 32 random bytes, base64url: 256 bits, so a link cannot be guessed. */
function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

type Trx = Transaction<DB>;

/**
 * One address is dealt with one request at a time: making an invitation, accepting one, and a change of role all take this
 * first, so two invitations cannot both stay live, and a demotion cannot meet a redemption half way. Held to the end of the
 * transaction.
 */
export async function lockAddress(trx: Trx, address: string): Promise<void> {
  await sql`select pg_advisory_xact_lock(hashtext(${`author_invite:${address.trim().toLowerCase()}`}))`.execute(trx);
}

/** Ends every invitation still open for an address: a change of that account's role makes them stale. */
export async function withdrawOpenInvites(trx: Trx, address: string): Promise<void> {
  await trx.updateTable("author_invite").set({ revoked_at: new Date() }).where("email", "=", address.trim().toLowerCase()).where("used_at", "is", null).where("revoked_at", "is", null).execute();
}

export type MadeInvite = { ok: true; token: string; email: string; expiresAt: Date } | { ok: false; message: string };

/**
 * Invites an address. A person who already writes cannot be invited again; a pending invitation for the same address is
 * replaced (revoked), so the address has one live link, the newest.
 */
export async function createInvite(db: Db, input: { email: string; createdBy: string }): Promise<MadeInvite> {
  const email = input.email.trim().toLowerCase();
  const token = newToken();
  const tokenHash = await hashToken(token);
  return db.transaction().execute(async (trx) => {
    await lockAddress(trx, email);
    const account = await trx.selectFrom("auth_user").select("role").where(sql<string>`lower(email)`, "=", email).executeTakeFirst();
    if (account && roleOf(account.role) !== "reader") {
      return { ok: false, message: `${email} already ${roleOf(account.role) === "superadmin" ? "is the superadmin" : "is an author"}.` } as const;
    }
    await withdrawOpenInvites(trx, email);
    const made = await trx
      .insertInto("author_invite")
      .values({ email, token_hash: tokenHash, created_by: input.createdBy, expires_at: sql<Date>`now() + ${INVITE_DAYS} * interval '1 day'` })
      .returning("expires_at")
      .executeTakeFirstOrThrow();
    return { ok: true, token, email, expiresAt: made.expires_at } as const;
  });
}

/** Every invitation, newest first, with its status read now. */
export async function listInvites(db: Db): Promise<(Selectable<AuthorInvite> & { status: InviteStatus })[]> {
  const rows = await db.selectFrom("author_invite").selectAll().orderBy("created_at", "desc").limit(200).execute();
  const now = new Date();
  return rows.map((row) => ({ ...row, status: inviteStatus(row, now) }));
}

/** Ends a pending invitation. A used, expired or already revoked one is left as it is. */
export async function revokeInvite(db: Db, id: string): Promise<boolean> {
  const done = await db
    .updateTable("author_invite")
    .set({ revoked_at: new Date() })
    .where("id", "=", id)
    .where("used_at", "is", null)
    .where("revoked_at", "is", null)
    .where("expires_at", ">", new Date())
    .executeTakeFirst();
  return Number(done.numUpdatedRows) > 0;
}

/** The invitation a link names, for the page that shows it; null for a malformed or unknown token. */
export async function inviteForToken(db: Db, token: string): Promise<(Row & { status: InviteStatus }) | null> {
  if (!TOKEN_SHAPE.test(token)) return null;
  const row = await db.selectFrom("author_invite").selectAll().where("token_hash", "=", await hashToken(token)).executeTakeFirst();
  return row ? { ...row, status: inviteStatus(row) } : null;
}

export type Accepted = { ok: true } | { ok: false; reason: "invalid" | "wrong_email"; status?: InviteStatus };

/**
 * The signed-in account takes the invitation: it must be pending and for this account's address. Atomic, so a link works once
 * even when two requests race. A reader becomes an author; an author or the superadmin keeps the role they have.
 */
export async function acceptInvite(db: Db, token: string, user: { id: string; email: string }): Promise<Accepted> {
  if (!TOKEN_SHAPE.test(token)) return { ok: false, reason: "invalid" };
  const tokenHash = await hashToken(token);
  return db.transaction().execute(async (trx) => {
    await lockAddress(trx, user.email);
    const invite = await trx.selectFrom("author_invite").selectAll().where("token_hash", "=", tokenHash).forUpdate().executeTakeFirst();
    if (!invite) return { ok: false, reason: "invalid" } as const;
    const status = inviteStatus(invite);
    if (status !== "pending") return { ok: false, reason: "invalid", status } as const;
    if (invite.email !== user.email.trim().toLowerCase()) return { ok: false, reason: "wrong_email" } as const;
    await trx.updateTable("author_invite").set({ used_at: new Date(), used_by: user.id }).where("id", "=", invite.id).execute();
    await trx.updateTable("auth_user").set({ role: "author", updated_at: new Date() }).where("id", "=", user.id).where("role", "=", "reader").execute();
    return { ok: true } as const;
  });
}
