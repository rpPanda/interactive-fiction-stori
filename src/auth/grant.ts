// Rights are two columns on the auth_user row, changed only here (npm run auth:grant) and never by sign-up input or an
// email match. Server code only; the script in scripts/auth-grant.ts is the command line around it.
import { sql } from "kysely";
import type { Db } from "@/src/db";

export const GRANT_ACTIONS = ["admin", "site-keys", "revoke-site-keys", "revoke-admin"] as const;
export type GrantAction = (typeof GRANT_ACTIONS)[number];

export const isGrantAction = (value: unknown): value is GrantAction => GRANT_ACTIONS.includes(value as GrantAction);

export interface GrantResult {
  email: string;
  /** What changed, in words; empty when the account already had the right asked for. */
  changes: string[];
  /** For `admin`: the worlds, books and stories that had no owner and now belong to the new admin. */
  assigned?: { worlds: number; works: number; stories: number };
}

/**
 * Sets a right on an existing account, found by its address (case does not matter). Granting admin also gives the new admin
 * every world, book and story nobody owns (a story with a reader already set is never touched), so the owner's own worlds become theirs; running it again changes nothing. The last
 * admin cannot be demoted. Nothing is read or printed beyond the address.
 */
export async function grant(db: Db, rawEmail: string, action: GrantAction): Promise<GrantResult> {
  const email = rawEmail.trim().toLowerCase();
  return db.transaction().execute(async (trx) => {
    const user = await trx.selectFrom("auth_user").select(["id", "role", "site_keys"]).where(sql<string>`lower(email)`, "=", email).forUpdate().executeTakeFirst();
    if (!user) throw new Error(`There is no account for ${email}. Sign up in the browser first.`);
    const changes: string[] = [];
    const set = async (values: { role: "user" | "admin" } | { site_keys: boolean }) => {
      await trx.updateTable("auth_user").set({ ...values, updated_at: new Date() }).where("id", "=", user.id).execute();
    };

    if (action === "admin") {
      if (user.role !== "admin") {
        await set({ role: "admin" });
        changes.push("made admin");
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

    if (action === "revoke-admin" && user.role === "admin") {
      // Every admin row is locked, so two demotions at once cannot each see the other as the one that stays.
      const admins = await trx.selectFrom("auth_user").select("id").where("role", "=", "admin").forUpdate().execute();
      if (admins.length <= 1) throw new Error("That is the last admin: make someone else an admin first.");
      await set({ role: "user" });
      changes.push("no longer admin");
    } else if (action === "site-keys" && !user.site_keys) {
      await set({ site_keys: true });
      changes.push("may build on the site's keys");
    } else if (action === "revoke-site-keys" && user.site_keys) {
      await set({ site_keys: false });
      changes.push("may no longer build on the site's keys");
    }
    return { email, changes };
  });
}
