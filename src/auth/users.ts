// Server code only. For scripts and the owner's setup: users made here skip the sign-up-closed check but are hashed and
// stored by Better Auth's own code, so they sign in the ordinary way.
import type { Role } from "./roles";
import { getAuth, type Auth } from "./server";

async function hashPassword(auth: Auth, password: string): Promise<string> {
  const context = await auth.$context;
  const { minPasswordLength, maxPasswordLength } = context.password.config;
  if (password.length < minPasswordLength || password.length > maxPasswordLength) {
    throw new Error(`The password must be ${minPasswordLength} to ${maxPasswordLength} characters.`);
  }
  return context.password.hash(password);
}

export async function createUser(
  input: { email: string; password: string; name?: string; role?: Role; siteKeys?: boolean },
  auth: Auth = getAuth(),
): Promise<{ id: string; email: string }> {
  const context = await auth.$context;
  const email = input.email.trim().toLowerCase();
  if (await context.internalAdapter.findUserByEmail(email)) throw new Error(`There is already an account for ${email}.`);
  const password = await hashPassword(auth, input.password);

  const user = await context.internalAdapter.createUser(
    { email, name: input.name?.trim() || email.split("@")[0], emailVerified: false, role: input.role ?? "reader", siteKeys: input.siteKeys ?? false },
    { method: "admin" },
  );
  try {
    await context.internalAdapter.linkAccount({ userId: user.id, providerId: "credential", accountId: user.id, password });
  } catch (error) {
    await context.internalAdapter.deleteUser(user.id);
    throw error;
  }
  return { id: user.id, email };
}

/** Sets the password of an existing account and signs it out everywhere. */
export async function resetPassword(input: { email: string; password: string }, auth: Auth = getAuth()): Promise<void> {
  const context = await auth.$context;
  const email = input.email.trim().toLowerCase();
  const found = await context.internalAdapter.findUserByEmail(email, { includeAccounts: true });
  if (!found) throw new Error(`There is no account for ${email}.`);
  const password = await hashPassword(auth, input.password);

  if (found.accounts.some((account) => account.providerId === "credential")) {
    await context.internalAdapter.updatePassword(found.user.id, password);
  } else {
    await context.internalAdapter.linkAccount({ userId: found.user.id, providerId: "credential", accountId: found.user.id, password });
  }
  await context.internalAdapter.deleteUserSessions(found.user.id);
}
