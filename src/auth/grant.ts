// Rights are two columns on the auth_user row, `role` and `site_keys`, changed only here (npm run auth:grant, and the superadmin's
// admin page for author and site-keys), by the invitation page (src/auth/invites.ts) and never by sign-up input or an email
// match. Superadmin is granted by the script alone. Server code only; scripts/auth-grant.ts is the command line around it.
import { sql } from "kysely";
import type { Db } from "@/src/db";
import { lockAddress, withdrawOpenInvites } from "./invites";
import { roleOf, type Role } from "./roles";

export const GRANT_ACTIONS = ["superadmin", "revoke-superadmin", "author", "revoke-author", "site-keys", "revoke-site-keys"] as const;
export type GrantAction = (typeof GRANT_ACTIONS)[number];

export const isGrantAction = (value: unknown): value is GrantAction => GRANT_ACTIONS.includes(value as GrantAction);

export interface GrantResult {
  email: string;
  /** What changed, in words; empty when the account already had the right asked for. */
  changes: string[];
  /** For `superadmin`: the worlds, books and stories that had no owner and now belong to the new superadmin. */
  assigned?: { worlds: number; works: number; stories: number };
}

/**
 * Sets a right on an existing account, found by its address (case does not matter). Granting superadmin also gives the new
 * superadmin every world, book and story nobody owns (a story with a reader already set is never touched), so the owner's own
 * worlds become theirs; running it again changes nothing. The last superadmin cannot be demoted. Taking authorship away makes
 * the account a reader again and ends its site-keys right; its worlds stay its own but the author side is closed to it.
 * Nothing is read or printed beyond the address.
 */
export async function grant(db: Db, rawEmail: string, action: GrantAction): Promise<GrantResult> {
  const email = rawEmail.trim().toLowerCase();
  return db.transaction().execute(async (trx) => {
    await lockAddress(trx, email);
    const user = await trx.selectFrom("auth_user").select(["id", "role", "site_keys"]).where(sql<string>`lower(email)`, "=", email).forUpdate().executeTakeFirst();
    if (!user) throw new Error(`There is no account for ${email}. Sign up in the browser first.`);
    const role = roleOf(user.role);
    const changes: string[] = [];
    // An invitation sent before the role changed must not undo the change later (a demoted author redeeming an old link).
    if (action !== "site-keys" && action !== "revoke-site-keys") await withdrawOpenInvites(trx, email);
    const set = async (values: { role: Role; site_keys?: boolean } | { site_keys: boolean }) => {
      await trx.updateTable("auth_user").set({ ...values, updated_at: new Date() }).where("id", "=", user.id).execute();
    };

    if (action === "superadmin") {
      if (role !== "superadmin") {
        await set({ role: "superadmin" });
        changes.push("made superadmin");
      }
      const worlds = await trx.updateTable("world").set({ owner_id: user.id }).where("owner_id", "is", null).executeTakeFirst();
      const works = await trx.updateTable("work").set({ owner_id: user.id }).where("owner_id", "is", null).executeTakeFirst();
      const stories = await trx.updateTable("story").set({ reader_id: user.id }).where("reader_id", "is", null).executeTakeFirst();
      const assigned = { worlds: Number(worlds.numUpdatedRows), works: Number(works.numUpdatedRows), stories: Number(stories.numUpdatedRows) };
      if (assigned.worlds || assigned.works || assigned.stories) {
        changes.push(`took ${assigned.worlds} worlds, ${assigned.works} books and ${assigned.stories} stories that had no owner`);
      }
      return { email, changes, assigned };
    }

    if (action === "revoke-superadmin" && role === "superadmin") {
      // Every superadmin row is locked, so two demotions at once cannot each see the other as the one that stays.
      const supers = await trx.selectFrom("auth_user").select("id").where("role", "=", "superadmin").forUpdate().execute();
      if (supers.length <= 1) throw new Error("That is the last superadmin: make someone else a superadmin first.");
      await set({ role: "reader", site_keys: false });
      changes.push("no longer superadmin");
    } else if (action === "author" && role === "reader") {
      await set({ role: "author" });
      changes.push("made author");
    } else if (action === "revoke-author") {
      if (role === "superadmin") throw new Error(`${email} is the superadmin: revoke that first.`);
      if (role === "author") {
        await set({ role: "reader", site_keys: false });
        changes.push("no longer an author");
      }
    } else if (action === "site-keys" && !user.site_keys) {
      if (role !== "author") throw new Error(`${email} is not an author${role === "superadmin" ? ": the superadmin builds on the site's keys already" : ": make them an author first"}.`);
      await set({ site_keys: true });
      changes.push("may build on the site's keys");
    } else if (action === "revoke-site-keys" && user.site_keys) {
      await set({ site_keys: false });
      changes.push("may no longer build on the site's keys");
    }
    return { email, changes };
  });
}

/** The accounts that are authors, for the superadmin's page. */
export async function listAuthors(db: Db) {
  return db.selectFrom("auth_user").select(["id", "name", "email", "site_keys", "created_at"]).where("role", "=", "author").orderBy("created_at").execute();
}
