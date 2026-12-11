"use server";
// A book's owner, or the superadmin, allows or revokes semantic search over the book's paragraphs (src/world/passage-index.ts).
// authorizeWork checks who may, and the editing switch with it. Allowing sends nothing: an index run does, under its ceiling.
// A refusal changes nothing; the page shows the state as it stands.

import { refresh } from "next/cache";
import { authorizeWork } from "@/src/auth/access";
import { viewerDb } from "@/src/viewer/queries";
import { setConsent } from "@/src/world/passage-index";

/** Allowing is the book's owner's alone: the superadmin may only revoke. A refusal changes nothing. */
export async function setSourceIndexing(workId: string, on: boolean): Promise<void> {
  const found = await authorizeWork(workId, "edit");
  const mayChange = found.ok && !!found.reader && typeof on === "boolean" && (!on || found.row.owner_id === found.reader.id);
  if (found.ok && found.reader && mayChange) await setConsent(viewerDb(), workId, on, found.reader.id);
  refresh();
}
