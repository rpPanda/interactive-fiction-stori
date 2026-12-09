// The current reader, for work that records who began it and whose key pays. Server code only; called from actions.
import type { Db } from "@/src/db";
import { currentReader } from "@/src/identity/reader";
import { NOBODY, type Who } from "./run";
import { hasReaderKey } from "./store";

/**
 * The current reader's id, and the same id as the key owner when they have a saved key this server can open. Makes an
 * anonymous reader only when asked (`create`, for the actions that begin work the site's per-reader limits must attribute);
 * otherwise a visitor with no reader id yet is nobody.
 */
export async function whoNow(db: Db, { create = false }: { create?: boolean } = {}): Promise<Who> {
  const reader = await currentReader({ create });
  if (!reader) return NOBODY;
  return { readerId: reader.id, keyOwner: (await hasReaderKey(db, reader.id)) ? reader.id : null };
}

/**
 * Who pays when this reader starts or answers work on the author side. The superadmin builds on the site's keys, even
 * with a key of their own saved for reading; an author on their own key when they have one, else on the site's, which
 * the access check (src/auth/access.ts, "spend") has already allowed or refused.
 */
export async function whoBuilds(db: Db): Promise<Who> {
  const reader = await currentReader({ create: true });
  if (!reader) return NOBODY;
  return reader.isSuperadmin ? { readerId: reader.id, keyOwner: null } : whoNow(db, { create: true });
}
