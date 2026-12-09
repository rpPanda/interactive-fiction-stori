// Makes an account, including for an address the web refuses to sign up (the owner's, the allowlist's).
// AUTH_PASSWORD=... npm run auth:user -- --email a@b.com --name "A B" [--admin]   (without AUTH_PASSWORD, asks at a hidden prompt)
import { parseArgs } from "node:util";
import { getAuth } from "@/src/auth/server";
import { createReservedUser } from "@/src/auth/users";
import { createDb } from "@/src/db";
import { readPassword } from "./auth-input";

async function main() {
  const { values } = parseArgs({ options: { email: { type: "string" }, name: { type: "string" }, admin: { type: "boolean" } } });
  if (!values.email) throw new Error("--email is required");
  const password = await readPassword();
  const db = createDb();
  try {
    const role = values.admin ? "admin" : "user";
    const user = await createReservedUser({ email: values.email, name: values.name, password, role }, getAuth(db));
    console.log(`created ${role} ${user.email} (${user.id})`);
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
