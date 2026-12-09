// Sets a new password for an account and signs it out everywhere: the reset for a reader who forgot theirs, until email reset exists.
// AUTH_PASSWORD=... npm run auth:password -- --email a@b.com   (without AUTH_PASSWORD, asks at a hidden prompt)
import { parseArgs } from "node:util";
import { getAuth } from "@/src/auth/server";
import { resetPassword } from "@/src/auth/users";
import { createDb } from "@/src/db";
import { readPassword } from "./auth-input";

async function main() {
  const { values } = parseArgs({ options: { email: { type: "string" } } });
  if (!values.email) throw new Error("--email is required");
  const password = await readPassword();
  const db = createDb();
  try {
    await resetPassword({ email: values.email, password }, getAuth(db));
    console.log(`password reset for ${values.email.toLowerCase()}; its sessions are ended`);
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
