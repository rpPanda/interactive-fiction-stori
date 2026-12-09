// Gives an existing account a right. Sign up in the browser first; this finds the account by its address.
//   npm run auth:grant -- <email> superadmin         the owner; also takes every world, book and story nobody owns. Only this script grants it
//   npm run auth:grant -- <email> revoke-superadmin  refused for the last superadmin
//   npm run auth:grant -- <email> author             a reader becomes an author (the admin page and invitations do this too)
//   npm run auth:grant -- <email> revoke-author      an author is a reader again; their worlds stay theirs, closed to editing
//   npm run auth:grant -- <email> site-keys          an author may build on the site's own model keys
//   npm run auth:grant -- <email> revoke-site-keys
// Prints only what changed.
import { createDb } from "@/src/db";
import { grant, GRANT_ACTIONS, isGrantAction } from "@/src/auth/grant";

async function main() {
  const [email, action, ...extra] = process.argv.slice(2);
  if (!email || !isGrantAction(action) || extra.length) throw new Error(`Usage: npm run auth:grant -- <email> ${GRANT_ACTIONS.join("|")}`);
  const db = createDb();
  try {
    const result = await grant(db, email, action);
    console.log(result.changes.length ? `${result.email}: ${result.changes.join("; ")}.` : `${result.email}: nothing to change.`);
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
