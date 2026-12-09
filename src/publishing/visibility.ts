// Who may open a world: the pure rules of docs/journeys/publishing.md, with no database and no request. The callers
// (src/auth/access.ts) load a world's gate and the viewer and ask here.
import { randomBytes } from "node:crypto";

export type Visibility = "private" | "unlisted" | "public";

/** Who is looking: their reader id (a user id or an anonymous id; null with neither), the admin role, and the share keys their browser holds. */
export type Viewer = { readerId: string | null; isAdmin: boolean; linkKeys: string[] };

/** What a world carries for the decision. `owner_id` null matches nobody. */
export type WorldGate = { owner_id: string | null; visibility: Visibility; share_key: string | null; removed_at: Date | null };

export type WorldAccess = "admin" | "owner" | "public" | "link";

/** 22 characters of base64url: 128 random bits. */
export const SHARE_KEY = /^[A-Za-z0-9_-]{22}$/;

export const newShareKey = (): string => randomBytes(16).toString("base64url");

/** A stored visibility, read as one of the three; anything else counts as private. */
export const visibilityOf = (value: string): Visibility => (value === "public" || value === "unlisted" ? value : "private");

/** Admin; else the owner (even when taken down, to see why); else nothing if taken down; else public; else the link's holder. */
export function worldAccess(viewer: Viewer, world: WorldGate): WorldAccess | null {
  if (viewer.isAdmin) return "admin";
  if (viewer.readerId !== null && world.owner_id !== null && viewer.readerId === world.owner_id) return "owner";
  if (world.removed_at) return null;
  if (world.visibility === "public") return "public";
  if (world.visibility === "unlisted" && world.share_key !== null && viewer.linkKeys.includes(world.share_key)) return "link";
  return null;
}

/** Shown on the front page and the world list: public and not taken down. Never depends on the viewer. */
export const worldListed = (world: Pick<WorldGate, "visibility" | "removed_at">): boolean => world.visibility === "public" && !world.removed_at;

/** Anyone with the link, or everyone: what other readers' stories in the world need, and not private or taken down. */
export const worldOpenToOthers = (world: Pick<WorldGate, "visibility" | "removed_at">): boolean => world.visibility !== "private" && !world.removed_at;

/** A story already begun can be read on and chosen in while its world is open to others, and always for the world's owner and admins. */
export const storyWorldOpen = (viewer: Viewer, world: WorldGate): boolean =>
  worldOpenToOthers(world) || viewer.isAdmin || (viewer.readerId !== null && world.owner_id !== null && viewer.readerId === world.owner_id);
