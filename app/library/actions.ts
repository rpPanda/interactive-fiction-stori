"use server";

// A signed-in reader's library, kept on the server so it follows them (docs/AUTH.md section 4B). The user is whoever
// the session says; no argument picks one. Each call also names the user the browser believes it is syncing for, and is
// refused (nothing written) when the session is someone else's: a stale tab cannot push under a new account.
import { getSessionUser } from "@/src/auth/session";
import { currentViewer } from "@/src/auth/access";
import { createDb, type Db } from "@/src/db";
import { isSyncedKey } from "@/src/library/keys";
import { checkPush, ForgetInput, PushInput, type Entry } from "@/src/library/schema";
import { forgetEntry, pullEntries, pushEntries } from "@/src/library/store";
import { worldAccess } from "@/src/publishing/visibility";
import { titleByPlanId } from "@/src/story/titles";
import { UUID } from "@/src/viewer/queries";

type Failed = { ok: false; error: string; reason?: "wrong-user" };
const SIGN_IN: Failed = { ok: false, error: "Sign in to keep a library." };
const WRONG_USER: Failed = { ok: false, error: "This browser's library belongs to another account.", reason: "wrong-user" };
const isExpected = (expectedUserId: unknown, user: { id: string }) => typeof expectedUserId === "string" && expectedUserId === user.id;

export type SavedTitleStatus =
  | { ok: true; title: { slug: string; title: string; world: string } | null }
  | { ok: false; error: string; reason?: "wrong-user" };

const globalForDb = globalThis as unknown as { libraryDb?: Db };
const libraryDb = () => (globalForDb.libraryDb ??= createDb());

export async function pullLibrary(expectedUserId: string): Promise<{ ok: true; entries: Entry[] } | Failed> {
  const user = await getSessionUser();
  if (!user) return SIGN_IN;
  if (!isExpected(expectedUserId, user)) return WRONG_USER;
  try {
    return { ok: true, entries: await pullEntries(libraryDb(), user.id) };
  } catch (error) {
    console.error("library pull failed", { user: user.id, error: error instanceof Error ? error.name : "unknown" });
    return { ok: false, error: "The library could not be read. Try again." };
  }
}

/** Merges the entries into the reader's library; a bad entry or a full library refuses the whole push. */
export async function pushLibrary(expectedUserId: string, entries: Entry[]): Promise<{ ok: true } | Failed> {
  const user = await getSessionUser();
  if (!user) return SIGN_IN;
  if (!isExpected(expectedUserId, user)) return WRONG_USER;
  const shape = PushInput.safeParse(entries);
  if (!shape.success) return { ok: false, error: "That push is not valid." };
  const checked = checkPush(shape.data, Date.now());
  if (!checked.ok) return checked;
  try {
    return await pushEntries(libraryDb(), user.id, checked.entries);
  } catch (error) {
    console.error("library push failed", { user: user.id, error: error instanceof Error ? error.name : "unknown" });
    return { ok: false, error: "The library could not be saved. Try again." };
  }
}

/** A book removed on this device is removed from the account, or another device would bring it back. */
export async function forgetLibraryKey(expectedUserId: string, key: string): Promise<{ ok: true } | Failed> {
  const user = await getSessionUser();
  if (!user) return SIGN_IN;
  if (!isExpected(expectedUserId, user)) return WRONG_USER;
  const shape = ForgetInput.safeParse(key);
  if (!shape.success || !isSyncedKey(shape.data)) return { ok: false, error: "That is not a synced library key." };
  try {
    await forgetEntry(libraryDb(), user.id, shape.data);
    return { ok: true };
  } catch (error) {
    console.error("library forget failed", { user: user.id, error: error instanceof Error ? error.name : "unknown" });
    return { ok: false, error: "The book could not be removed from your account. Try again." };
  }
}

/** A local save may link back only while the signed-in reader can still open the listed title and its world. */
export async function savedTitleStatus(expectedUserId: string, planId: string): Promise<SavedTitleStatus> {
  const user = await getSessionUser();
  if (!user) return SIGN_IN;
  if (!isExpected(expectedUserId, user)) return WRONG_USER;
  if (typeof planId !== "string" || !UUID.test(planId)) return { ok: true, title: null };

  try {
    const current = await currentViewer();
    const viewer = { ...current, readerId: user.id };
    const title = await titleByPlanId(libraryDb(), planId, { readerId: user.id });
    if (!title || !worldAccess(viewer, title.world.gate)) return { ok: true, title: null };
    return { ok: true, title: { slug: title.slug, title: title.title, world: title.world.name } };
  } catch (error) {
    console.error("saved title check failed", { user: user.id, error: error instanceof Error ? error.name : "unknown" });
    return { ok: false, error: "The saved title could not be checked. Try again." };
  }
}
