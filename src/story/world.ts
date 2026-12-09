// What the story creator reads of a world: its profile and voice, and its most-named characters and places.
import type { Db } from "@/src/db";
import { ANCHOR_ASPECT, type Rating } from "@/src/world/operations";
import { parseCadence, type Cadence } from "./telling/cadence";
import { readiness } from "@/src/world/ready";
import { snapshotAt } from "@/src/world/snapshot";

/** Who a rated world's stories are for: the reader's "For" line, and the one line each model is told. */
export const AUDIENCE: Record<Rating, { reader: string; models: string }> = {
  everyone: { reader: "Everyone: nothing frightening beyond a lively adventure", models: "Stories in this world are for readers of every age: keep menace and any violence mild." },
  teens: { reader: "12 and over: crime and menace, nothing graphic", models: "Stories in this world are for readers of twelve and over: crime and menace are fine, nothing graphic." },
  adults: { reader: "Adults: darker matter, handled with care", models: "Stories in this world are for adult readers: darker matter is allowed, handled with care." },
};

export interface WorldMaterial {
  id: string;
  name: string;
  /** Who the author rated the world's stories for, or null if it has no rating yet. */
  rating: Rating | null;
  /** Profile and voice lines, by field: "period", "setting", "pointOfView"… */
  profile: { field: string; text: string }[];
  /** How the books are told: voice aspects and devices, each with the paragraphs that show it. */
  voice: { field: string; text: string; passages: string[] }[];
  /** The world's prose anchor: its cadence in a line, and the addresses of the paragraphs of the passage that shows it; null before one is set. */
  anchor?: { text: string; passages: string[] } | null;
  characters: { name: string; description: string }[];
  places: { name: string; description: string }[];
}

/** How many of a world's most-named characters the story creator reads. */
export const CHARACTERS = 40;
const PLACES = 25;

/** The profile, voice and cast a world's material is made from, as the live projection or a snapshot gives them. */
interface Source {
  rating: Rating | null;
  profile: unknown;
  voice: unknown;
  devices: unknown;
  top: (kind: string, limit: number) => Promise<{ name: string; description: string }[]>;
}

async function liveSource(db: Db, worldId: string): Promise<Source> {
  const { rating } = await readiness(db, worldId);
  const row = await db.selectFrom("world_profile").select(["profile", "voice", "devices"]).where("world_id", "=", worldId).executeTakeFirst();
  const top = (kind: string, limit: number) =>
    db
      .selectFrom("entity")
      .select(["name", "description"])
      .where("world_id", "=", worldId)
      .where("status", "=", "active")
      .where("kind", "=", kind)
      .orderBy("mention_count", "desc")
      .orderBy("name")
      .orderBy("id")
      .limit(limit)
      .execute();
  return { rating, profile: row?.profile, voice: row?.voice, devices: row?.devices, top };
}

async function snapshotSource(db: Db, worldId: string, seq: number): Promise<Source> {
  const { state, mentions } = await snapshotAt(db, worldId, seq);
  const top = async (kind: string, limit: number) =>
    Object.values(state.entities)
      .filter((e) => e.status === "active" && e.kind === kind)
      .sort((a, b) => (mentions[b.id] ?? 0) - (mentions[a.id] ?? 0) || a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1))
      .slice(0, limit)
      .map(({ name, description }) => ({ name, description }));
  return { rating: state.rating ?? null, profile: state.profile, voice: state.voice, devices: state.devices, top };
}

/** A world's material at the seq a story pinned, or from the live projection for a story that pinned none. */
export async function loadWorldMaterial(db: Db, worldId: string, seq?: number | string | null): Promise<WorldMaterial> {
  const world = await db.selectFrom("world").select(["id", "name"]).where("id", "=", worldId).executeTakeFirstOrThrow();
  const source = seq == null ? await liveSource(db, worldId) : await snapshotSource(db, worldId, Number(seq));
  const voiceRecord = (source.voice ?? {}) as Record<string, { text?: string; passages?: string[] }>;
  const { [ANCHOR_ASPECT]: anchor, ...voiceLines } = voiceRecord;
  const lines = (record: unknown) =>
    Object.entries((record ?? {}) as Record<string, { text?: string }>).flatMap(([field, v]) => (v?.text ? [{ field, text: v.text }] : []));
  return {
    id: world.id,
    name: world.name,
    rating: source.rating,
    profile: [...lines(source.profile), ...lines(voiceLines)],
    voice: [
      ...Object.entries(voiceLines),
      ...Object.values((source.devices ?? {}) as Record<string, { name?: string; text?: string; passages?: string[] }>).map(
        (d) => [d.name ?? "device", d] as const,
      ),
    ].flatMap(([field, v]) => (v?.text ? [{ field, text: v.text, passages: v.passages ?? [] }] : [])),
    anchor: anchor?.text && anchor.passages?.length ? { text: anchor.text, passages: anchor.passages } : null,
    characters: await source.top("character", CHARACTERS),
    places: await source.top("place", PLACES),
  };
}

/** The text of book paragraphs by address, in the order asked; missing ones are left out. */
export async function passageTexts(db: Db, addresses: string[]): Promise<string[]> {
  if (!addresses.length) return [];
  const rows = await db.selectFrom("block").select(["address", "text"]).where("address", "in", addresses).execute();
  const byAddress = new Map(rows.map((r) => [r.address, r.text]));
  return addresses.flatMap((a) => byAddress.get(a) ?? []);
}

/** The cadence a world's anchor line states, or null when it has none (or an editor reworded it past reading). */
export const cadenceOfWorld = (world: Pick<WorldMaterial, "anchor">): Cadence | null => (world.anchor ? parseCadence(world.anchor.text) : null);

/** A world's cadence read from its anchor line alone, at the seq a story pinned or (with none) from the live projection. */
export async function loadCadence(db: Db, worldId: string, seq?: number | string | null): Promise<Cadence | null> {
  const voice =
    seq == null
      ? (await db.selectFrom("world_profile").select("voice").where("world_id", "=", worldId).executeTakeFirst())?.voice
      : (await snapshotAt(db, worldId, Number(seq))).state.voice;
  const anchor = (voice as Record<string, { text?: string }> | undefined)?.[ANCHOR_ASPECT];
  return anchor?.text ? parseCadence(anchor.text) : null;
}
