"use server";

// A signed-in reader's library, kept on the server so it follows them (docs/AUTH.md section 4B). The user is whoever
// the session says; no argument names one. An anonymous caller is refused and nothing is written.
import { getSessionUser } from "@/src/auth/session";
import { createDb, type Db } from "@/src/db";
import { keyKind } from "@/src/library/keys";
import { checkPush, ForgetInput, PushInput, type Entry } from "@/src/library/schema";
import { forgetEntry, pullEntries, pushEntries } from "@/src/library/store";

type Failed = { ok: false; error: string };
const SIGN_IN: Failed = { ok: false, error: "Sign in to keep a library." };

const globalForDb = globalThis as unknown as { libraryDb?: Db };
const libraryDb = () => (globalForDb.libraryDb ??= createDb());

export async function pullLibrary(): Promise<{ ok: true; entries: Entry[] } | Failed> {
  const user = await getSessionUser();
  if (!user) return SIGN_IN;
  try {
    return { ok: true, entries: await pullEntries(libraryDb(), user.id) };
  } catch (error) {
    console.error("library pull failed", { user: user.id, error: error instanceof Error ? error.name : "unknown" });
    return { ok: false, error: "The library could not be read. Try again." };
  }
}

/** Merges the entries into the reader's library; a bad entry or a full library refuses the whole push. */
export async function pushLibrary(entries: Entry[]): Promise<{ ok: true } | Failed> {
  const user = await getSessionUser();
  if (!user) return SIGN_IN;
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
export async function forgetLibraryKey(key: string): Promise<{ ok: true } | Failed> {
  const user = await getSessionUser();
  if (!user) return SIGN_IN;
  const shape = ForgetInput.safeParse(key);
  if (!shape.success || !keyKind(shape.data)) return { ok: false, error: "That is not a library key." };
  try {
    await forgetEntry(libraryDb(), user.id, shape.data);
    return { ok: true };
  } catch (error) {
    console.error("library forget failed", { user: user.id, error: error instanceof Error ? error.name : "unknown" });
    return { ok: false, error: "The book could not be removed from your account. Try again." };
  }
}
