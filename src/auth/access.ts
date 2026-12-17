// The one place that turns an id from a request into a row its reader may use (docs/AUTH.md section 3). Server code only.
//
// `authorize*` answer with a result, for actions and route handlers; `require*` call them and end a page with notFound().
// What a reader may do with a world, a book or a build: "view" it, "edit" it, or "spend" on it (a model call).
//   - Editing off (WORLD_EDITING): the author side is read-only and needs no account. "view" of a world follows the old
//     public rule (every book public domain); everything else is refused.
//   - Editing on: the reader must be signed in, be an author (or the superadmin), and own the row or be the superadmin. A row
//     with no owner is the superadmin's alone. A reader, and an author who has been made a reader again, get the answer a
//     stranger's row gets: the author side does not exist for them.
//     "spend" adds a key: the site's (the superadmin, or an author granted site keys) or the reader's own.
// A refusal says the same thing whether the row is missing or somebody else's.
import { notFound } from "next/navigation";
import type { Selectable } from "kysely";
import type { Db } from "@/src/db";
import type { BuildJob, Work, World } from "@/src/db/types";
import { currentReader, type Reader } from "@/src/identity/reader";
import { hasReaderKey } from "@/src/keys/store";
import { readLinkKeys } from "@/src/publishing/links";
import { TAKEN_DOWN } from "@/src/publishing/messages";
import { mayTakeDown, PUBLIC_ID, storyAccess, visibilityOf, worldAccess, worldOpenToOthers, type StoryAccess, type StoryGate, type Viewer, type WorldAccess, type WorldGate } from "@/src/publishing/visibility";
import { guestEditionStatus } from "@/src/publishing/guest-editions";
import { getWorld, listWorlds, UUID, viewerDb, type OwnerScope } from "@/src/viewer/queries";
import { listBuilds } from "@/src/viewer/author";
import { editingEnabled, EditingOff } from "@/src/world/edits";

export type Need = "view" | "edit" | "spend";

const SIGN_IN = "Sign in to bring in a book.";
const SIGN_IN_TO_SHARE = "Sign in to do that.";
const NOT_AUTHOR = "Bringing in a book is for authors, by invitation.";
export const NEEDS_KEY = "Add your own key in Settings to do this.";
const EDITING_OFF = new EditingOff().message;
const MISSING = { world: "We can't find this world.", book: "We can't find this book.", reading: "We can't find this reading.", edition: "We can't find this edition." } as const;

export type Refusal = { ok: false; reason: "editing_off" | "not_found" | "not_author" | "needs_key" | "taken_down" | "sign_in"; message: string };
export type Allowed<T> = { ok: true; reader: Reader | null; row: T };
export type Verdict<T> = Allowed<T> | Refusal;

const refuse = (reason: Refusal["reason"], kind: keyof typeof MISSING): Refusal => ({
  ok: false,
  reason,
  message: reason === "editing_off" ? EDITING_OFF : reason === "needs_key" ? NEEDS_KEY : reason === "not_author" ? NOT_AUTHOR : reason === "sign_in" ? SIGN_IN_TO_SHARE : reason === "taken_down" ? TAKEN_DOWN : MISSING[kind],
});

/** The superadmin, or the row's owner. NULL matches nobody but the superadmin; compared here in JS on the loaded row. */
const mayUse = (reader: Reader, ownerId: string | null) => reader.isSuperadmin || (ownerId !== null && ownerId === reader.id);

async function paysItself(db: Db, reader: Reader): Promise<boolean> {
  return reader.canBuildOnSiteKeys || (await hasReaderKey(db, reader.id));
}

async function signedIn(): Promise<Reader | null> {
  const reader = await currentReader();
  return reader?.kind === "user" ? reader : null;
}

/** A signed-in author or the superadmin, with editing on. A signed-in reader is refused: the author side is not theirs. */
export async function authorizeAuthor(): Promise<Verdict<Reader>> {
  if (!editingEnabled()) return refuse("editing_off", "world");
  const reader = await signedIn();
  if (!reader) return { ...refuse("not_found", "world"), message: SIGN_IN };
  return reader.isAuthor ? { ok: true, reader, row: reader } : refuse("not_author", "world");
}

export async function requireAuthor(): Promise<Reader> {
  const found = await authorizeAuthor();
  if (!found.ok) notFound();
  return found.row;
}

/** Only the superadmin, whatever the editing switch says (the pages that read server files or show what the owner spends). */
export async function authorizeSuperadmin(): Promise<Verdict<Reader>> {
  const reader = await signedIn();
  return reader?.isSuperadmin ? { ok: true, reader, row: reader } : refuse("not_found", "world");
}

export async function requireSuperadmin(): Promise<Reader> {
  const found = await authorizeSuperadmin();
  if (!found.ok) notFound();
  return found.row;
}

async function ownedRow<T extends { owner_id: string | null }>(
  kind: keyof typeof MISSING,
  need: Need,
  load: (db: Db) => Promise<T | undefined>,
  db: Db,
): Promise<Verdict<T>> {
  if (!editingEnabled()) return refuse(need === "view" ? "not_found" : "editing_off", kind);
  const reader = await signedIn();
  if (!reader?.isAuthor) return refuse("not_found", kind);
  const row = await load(db);
  if (!row || !mayUse(reader, row.owner_id)) return refuse("not_found", kind);
  if (need === "spend" && !(await paysItself(db, reader))) return refuse("needs_key", kind);
  return { ok: true, reader, row };
}

export async function authorizeWorld(worldId: string, need: Need, db: Db = viewerDb()): Promise<Verdict<Selectable<World>>> {
  if (!UUID.test(worldId)) return refuse("not_found", "world");
  if (!editingEnabled()) {
    if (need !== "view") return refuse("editing_off", "world");
    // Read-only, no account: only a world built wholly from public-domain books, as it has always been.
    const world = await getWorld(db, worldId);
    return world ? { ok: true, reader: await currentReader(), row: world } : refuse("not_found", "world");
  }
  return ownedRow("world", need, (d) => d.selectFrom("world").selectAll().where("id", "=", worldId).executeTakeFirst(), db);
}

export async function requireWorld(worldId: string, need: Need = "view"): Promise<Selectable<World>> {
  const found = await authorizeWorld(worldId, need);
  if (!found.ok) notFound();
  return found.row;
}

export async function authorizeWork(workId: string, need: Need, db: Db = viewerDb()): Promise<Verdict<Selectable<Work>>> {
  if (!UUID.test(workId)) return refuse("not_found", "book");
  return ownedRow("book", need, (d) => d.selectFrom("work").selectAll().where("id", "=", workId).executeTakeFirst(), db);
}

export async function requireWork(workId: string, need: Need = "view"): Promise<Selectable<Work>> {
  const found = await authorizeWork(workId, need);
  if (!found.ok) notFound();
  return found.row;
}

/** A build, owned through its book: before the world exists, build_job has no world to ask. */
export type OwnedJob = Selectable<BuildJob> & { owner_id: string | null };

export async function authorizeJob(jobId: string, need: Need, db: Db = viewerDb()): Promise<Verdict<OwnedJob>> {
  if (!UUID.test(jobId)) return refuse("not_found", "reading");
  return ownedRow(
    "reading",
    need,
    (d) =>
      d
        .selectFrom("build_job")
        .innerJoin("work", "work.id", "build_job.work_id")
        .selectAll("build_job")
        .select("work.owner_id")
        .where("build_job.id", "=", jobId)
        .executeTakeFirst(),
    db,
  );
}

export async function requireJob(jobId: string, need: Need = "view"): Promise<OwnedJob> {
  const found = await authorizeJob(jobId, need);
  if (!found.ok) notFound();
  return found.row;
}

/** Who is looking, for the reader side: the reader id (none for a visitor with no cookie), whether it is the superadmin, and the share keys this browser holds. */
export async function currentViewer(): Promise<Viewer> {
  const reader = await currentReader();
  return { readerId: reader?.id ?? null, isAdmin: reader?.isSuperadmin ?? false, linkKeys: await readLinkKeys() };
}

/** What the reader side needs of a world to decide, with its name. */
export type GatedWorld = Pick<Selectable<World>, "id" | "name"> & WorldGate;

/**
 * The reader gate for a world, beside the author gate above: whether this viewer may open the world's pages, begin a story
 * in it or see its pictures (docs/journeys/publishing.md). A missing world, a closed one and a bad id are one answer.
 * It does not say the world is ready for a story; the engine's own checks do.
 */
export async function readableWorld(worldId: string, db: Db = viewerDb()): Promise<{ ok: true; access: WorldAccess; row: GatedWorld } | Refusal> {
  if (!UUID.test(worldId)) return refuse("not_found", "world");
  const row = await db.selectFrom("world").select(["id", "name", "owner_id", "visibility", "share_key", "removed_at"]).where("id", "=", worldId).executeTakeFirst();
  const access = row ? worldAccess(await currentViewer(), { ...row, visibility: visibilityOf(row.visibility) }) : null;
  return row && access ? { ok: true, access, row: { ...row, visibility: visibilityOf(row.visibility) } } : refuse("not_found", "world");
}

export async function requireReadableWorld(worldId: string) {
  const found = await readableWorld(worldId);
  if (!found.ok) notFound();
  return found;
}

/**
 * The worlds this reader may list: with editing on, their own (the superadmin: all); with editing off, the public ones, to anyone.
 * Not-found for an anonymous reader with editing on, as for every author page.
 */
export async function visibleWorlds(db: Db = viewerDb()) {
  return listWorlds(db, await listScope());
}

/** Builds still in hand that this reader may see: none with editing off. */
export async function visibleBuilds(db: Db = viewerDb()) {
  if (!editingEnabled()) return [];
  return listBuilds(db, await listScope());
}

async function listScope(): Promise<OwnerScope> {
  if (!editingEnabled()) return "all";
  const reader = await requireAuthor();
  return reader.isSuperadmin ? "all" : { ownerId: reader.id };
}

/** A story with what the reader gate decides on: its own gate, and the gate of the world it is set in. */
export type GatedStory = StoryGate & { id: string; world_id: string; public_id: string | null; published_at: Date | null; removed_by: string | null; world: GatedWorld };

async function loadGatedStory(db: Db, by: { publicId: string } | { storyId: string } | { artToken: string }): Promise<GatedStory | null> {
  const row = await db
    .selectFrom("story")
    .innerJoin("world", "world.id", "story.world_id")
    .select(["story.id", "story.world_id", "story.reader_id", "story.visibility", "story.public_id", "story.published_at", "story.removed_at", "story.removed_by", "world.name", "world.owner_id", "world.visibility as world_visibility", "world.share_key", "world.removed_at as world_removed_at"])
    .$if("publicId" in by, (q) => q.where("story.public_id", "=", (by as { publicId: string }).publicId))
    .$if("storyId" in by, (q) => q.where("story.id", "=", (by as { storyId: string }).storyId))
    .$if("artToken" in by, (q) => q.where("story.art_token", "=", (by as { artToken: string }).artToken))
    .executeTakeFirst();
  if (!row) return null;
  return {
    id: row.id,
    world_id: row.world_id,
    reader_id: row.reader_id,
    visibility: visibilityOf(row.visibility),
    public_id: row.public_id,
    published_at: row.published_at,
    removed_at: row.removed_at,
    removed_by: row.removed_by,
    world: { id: row.world_id, name: row.name, owner_id: row.owner_id, visibility: visibilityOf(row.world_visibility), share_key: row.share_key, removed_at: row.world_removed_at },
  };
}

/**
 * The reader gate for a shared edition (docs/journeys/publishing.md, /e/[id]): the story with how this viewer may see it. The
 * address is its public id, or (for its owner alone, who holds it already) the story's own id. A missing story, a closed one and a bad id are one answer.
 */
export async function readableStory(address: string, db: Db = viewerDb()): Promise<{ ok: true; access: StoryAccess; story: GatedStory } | Refusal> {
  const by = PUBLIC_ID.test(address) ? { publicId: address } : UUID.test(address) ? { storyId: address } : null;
  const story = by ? await loadGatedStory(db, by) : null;
  const viewer = await currentViewer();
  const access = story ? storyAccess(viewer, story, story.world) : null;
  // The story's own id is its owner's capability, and nobody else's way in.
  if (!story || !access || (by && "storyId" in by && access !== "owner")) return refuse("not_found", "edition");
  return { ok: true, access, story };
}

/** A signed-out reader may use only the public address and the owner's current, fully eligible consent. */
export async function readableGuestEdition(address: string, db: Db = viewerDb()) {
  if (!PUBLIC_ID.test(address)) return refuse("not_found", "edition");
  const status = await guestEditionStatus(db, { publicId: address });
  if (!status?.allowed) return refuse("not_found", "edition");
  return { ok: true as const, access: "guest" as const, story: status.story, status };
}

/**
 * Whether this viewer may be served a picture that belongs to one story (its frontispiece), named by the story's art token: by the
 * rule that lets them read the story (storyAccess: the superadmin, its reader, or anyone it is shared with while its world is open),
 * never by the world's. The token must belong to a story of this world. A story that is missing, private to someone else, taken
 * down or in a closed world, and a token that is not one, are one answer.
 */
export async function readableStoryArt(artToken: string, worldId: string, db: Db = viewerDb()): Promise<boolean> {
  if (!UUID.test(artToken)) return false;
  const story = await loadGatedStory(db, { artToken });
  return story !== null && story.world_id === worldId && storyAccess(await currentViewer(), story, story.world) !== null;
}

export async function requireReadableStory(address: string) {
  const found = await readableStory(address);
  if (!found.ok) notFound();
  return found;
}

/** A story the signed-in reader began, for what only its owner may do (share it, stop sharing it). Not for an admin: they may only take it down. */
export async function authorizeStoryOwner(storyId: string, db: Db = viewerDb()): Promise<{ ok: true; reader: Reader; story: GatedStory } | Refusal> {
  if (!UUID.test(storyId)) return refuse("not_found", "edition");
  const reader = await signedIn();
  if (!reader) return refuse("sign_in", "edition");
  const story = await loadGatedStory(db, { storyId });
  if (!story || story.reader_id !== reader.id) return refuse("not_found", "edition");
  return { ok: true, reader, story };
}

/**
 * A story the signed-in reader may take down, named by its edition address (the public id, never the story's own id, which only its
 * reader holds): any, for the superadmin; one set in a world they own and shared (not private), for its author. A refusal says what a
 * missing story says.
 */
export async function authorizeTakeDown(address: string, db: Db = viewerDb()): Promise<{ ok: true; reader: Reader; story: GatedStory } | Refusal> {
  if (!PUBLIC_ID.test(address)) return refuse("not_found", "edition");
  const reader = await signedIn();
  if (!reader) return refuse("sign_in", "edition");
  const story = await loadGatedStory(db, { publicId: address });
  if (!story || !mayTakeDown({ readerId: reader.id, isAdmin: reader.isSuperadmin, linkKeys: [] }, story.world, story)) return refuse("not_found", "edition");
  return { ok: true, reader, story };
}

/** A taken-down story the superadmin may bring back, named by its edition address. */
export async function authorizeRestore(address: string, db: Db = viewerDb()): Promise<{ ok: true; story: GatedStory } | Refusal> {
  const story = PUBLIC_ID.test(address) && (await currentViewer()).isAdmin ? await loadGatedStory(db, { publicId: address }) : null;
  return story ? { ok: true, story } : refuse("not_found", "edition");
}

/** Whether a world is open to others: what a story needs of its world to be opened itself. */
export const storyWorldOpenToOthers = (story: GatedStory) => worldOpenToOthers(story.world);
