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
