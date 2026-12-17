// Who may open a world: the pure rules of docs/journeys/publishing.md, with no database and no request. The callers
// (src/auth/access.ts) load a world's gate and the viewer and ask here.
import { randomBytes } from "node:crypto";
import type { Rating } from "@/src/world/operations";

export type Visibility = "private" | "unlisted" | "public";

/** The complete server-side gate for offering an edition to signed-out readers. */
export type GuestEditionGate = {
  storyVisibility: Visibility;
  storyRemoved: boolean;
  publicAddress: boolean;
  published: boolean;
  consentGeneration: string | null;
  worldVisibility: Visibility;
  worldRemoved: boolean;
  worldArchived: boolean;
  worldGeneration: string;
  rating: Rating | null;
  ready: boolean;
  sourceCount: number;
  unconfirmedSourceCount: number;
  finished: boolean;
};

export const guestEditionEligible = (gate: GuestEditionGate): boolean =>
  gate.storyVisibility === "public" &&
  !gate.storyRemoved &&
  gate.publicAddress &&
  gate.published &&
  gate.worldVisibility === "public" &&
  !gate.worldRemoved &&
  !gate.worldArchived &&
  gate.rating === "everyone" &&
  gate.ready &&
  gate.sourceCount > 0 &&
  gate.unconfirmedSourceCount === 0 &&
  gate.finished;

/** The owner's consent is current only for the exact world eligibility generation they approved. */
export const guestEditionAllowed = (gate: GuestEditionGate): boolean =>
  guestEditionEligible(gate) && gate.consentGeneration !== null && gate.consentGeneration === gate.worldGeneration;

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

/** What a story carries for the decision: who began it (a user id or an anonymous id), who may open it, and whether an admin took it down. */
export type StoryGate = { reader_id: string | null; visibility: Visibility; removed_at: Date | null };

export type StoryAccess = "admin" | "owner" | "open";

/** The address of a shared edition, /e/<id>: 22 characters of base64url, made on first opening, like a world's share key. */
export const PUBLIC_ID = SHARE_KEY;

/**
 * Admin; else nothing if the story's world is private or taken down and the viewer is not the world's owner (a world made
 * private closes everything in it); else the story's owner; else nothing if taken down; else open to anyone when unlisted or
 * public. A world's owner sees a reader's story only when it is open, never one that is private.
 */
export function storyAccess(viewer: Viewer, story: StoryGate, world: WorldGate): StoryAccess | null {
  if (viewer.isAdmin) return "admin";
  const ownsWorld = viewer.readerId !== null && world.owner_id !== null && viewer.readerId === world.owner_id;
  if ((world.visibility === "private" || world.removed_at) && !ownsWorld) return null;
  if (viewer.readerId !== null && story.reader_id !== null && viewer.readerId === story.reader_id) return "owner";
  if (story.removed_at) return null;
  return story.visibility !== "private" ? "open" : null;
}

/** Listed under "Stories set here" on its world's page: public, not taken down, in a world open to others. Never depends on the viewer. */
export const storyListed = (story: Pick<StoryGate, "visibility" | "removed_at">, world: Pick<WorldGate, "visibility" | "removed_at">): boolean =>
  story.visibility === "public" && !story.removed_at && worldOpenToOthers(world);

/**
 * Who may take a story down: an admin, any; the owner of the world it is set in, only while it is shared (by link or with everyone), since a
 * private story is its reader's alone. Who may bring it back: an admin alone.
 */
export const mayTakeDown = (viewer: Viewer, world: Pick<WorldGate, "owner_id">, story: Pick<StoryGate, "visibility">): boolean =>
  viewer.isAdmin || (viewer.readerId !== null && world.owner_id !== null && viewer.readerId === world.owner_id && story.visibility !== "private");

/** Why someone reports a story: a closed list. */
export const REPORT_REASONS = ["rating", "harmful", "rights", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export const REPORT_LABEL: Record<ReportReason, string> = { rating: "Not right for its rating", harmful: "Hateful, harassing or harmful", rights: "Copied without permission", other: "Something else" };
export const REPORT_NOTE_MAX = 1000;
/** The most reports one account may send in a day. */
export const REPORTS_PER_DAY = 20;
