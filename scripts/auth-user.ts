// Makes an account, also when web sign-up is closed: a reader unless --author or --superadmin is given. --site-keys lets an author
// build on the site's keys. Rights can be changed later with auth:grant.
// AUTH_PASSWORD=... npm run auth:user -- --email a@b.com --name "A B" [--author | --superadmin] [--site-keys]   (without AUTH_PASSWORD, asks at a hidden prompt)
import { parseArgs } from "node:util";
import { getAuth } from "@/src/auth/server";
import { createUser } from "@/src/auth/users";
import { createDb } from "@/src/db";
import { readPassword } from "./auth-input";

async function main() {
  const { values } = parseArgs({
    options: { email: { type: "string" }, name: { type: "string" }, author: { type: "boolean" }, superadmin: { type: "boolean" }, "site-keys": { type: "boolean" } },
  });
  if (!values.email) throw new Error("--email is required");
  const password = await readPassword();
  const db = createDb();
  try {
    if (values.author && values.superadmin) throw new Error("Choose --author or --superadmin, not both.");
    const role = values.superadmin ? "superadmin" : values.author ? "author" : "reader";
    const siteKeys = values["site-keys"] ?? false;
    const user = await createUser({ email: values.email, name: values.name, password, role, siteKeys }, getAuth(db));
    console.log(`created ${role}${siteKeys ? " with site keys" : ""} ${user.email} (${user.id})`);
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
