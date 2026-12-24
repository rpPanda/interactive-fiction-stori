// What the story creator reads of a world: its profile and voice, and its most-named characters and places.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { worldLens } from "@/src/agents/tools/world";
import type { Db } from "@/src/db";
import { ANCHOR_ASPECT, type Rating } from "@/src/world/operations";
import { namedLimits, neverAppear } from "./limits";
import { parseCadence, type Cadence } from "./telling/cadence";
import { readiness } from "@/src/world/ready";
import { earlierLines } from "./chronicler/earlier";
import { readerSnapshot } from "@/src/world/reader-world";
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
  /** How the world works, as the author's lore rules say it (a rule that only shapes the telling, never a hard rule code enforces): they reach the writer's voice sheet. */
  rules?: string[];
  /**
   * For a story written in a reader's world: what the reader's earlier stories left true of each person, by name, a few lines.
   * Absent for a story with no reader's world, a story that begins at a seat (it reads the book as it stood there), and planning.
   */
  earlier?: Record<string, string[]>;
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
  rules: unknown;
  top: (kind: string, limit: number) => Promise<{ bookName: string; name: string; description: string }[]>;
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
      .execute()
      .then((people) => people.map((person) => ({ ...person, bookName: person.name })));
  const rules = await db.selectFrom("world_rule").select(["text", "binding"]).where("world_id", "=", worldId).orderBy("id").execute();
  return { rating, profile: row?.profile, voice: row?.voice, devices: row?.devices, rules, top };
}

/**
 * The world as a story that begins at a part of the book may read it (`asOf`): a line of the profile, the voice or a device
 * (and the cadence anchor) only where it cites passages and every one of them lies at or before that part (a line that also
 * cites a later passage may say what the later one shows, and a line that cites nothing has nothing to show it by); only the
 * people and places the book has met and named by then, each under the name the book has used by then and described by its
 * sheet's summary on the same terms, never by the whole-book description.
 */
async function snapshotSource(db: Db, worldId: string, seq: number, asOf?: string, readerWorldId?: string, readerWorldOps?: number): Promise<Source> {
  const own = readerWorldId ? await readerSnapshot(db, readerWorldId, readerWorldOps) : null;
  const { state, mentions } = own ?? (await snapshotAt(db, worldId, seq));
  const invented = own?.invented ?? [];
  const lens = asOf ? await worldLens(db, { worldId, seq, asOf, ...(readerWorldId ? { readerWorldId, ...(readerWorldOps === undefined ? {} : { readerWorldOps }) } : {}) }) : null;
  const cut = (record: unknown) =>
    !lens
      ? record
      : Object.fromEntries(
          Object.entries((record ?? {}) as Record<string, { passages?: string[] }>).flatMap(([field, v]) => (lens.wholly(v?.passages ?? []) ? [[field, v]] : [])),
        );
  const described = (id: string, description: string) => {
    if (!lens) return description;
    const line = state.sheets[id]?.summary;
    return line && lens.wholly(line.passages) ? line.text : "";
  };
  // A story that begins at a seat calls each person and place by the name the book has used by then: its own name if a paragraph
  // at or before the cutoff uses it, else the alias used first; one the book has named in no form yet is not listed.
  const top = async (kind: string, limit: number) =>
    Object.values(state.entities)
      .filter((e) => e.status === "active" && e.kind === kind && !invented.includes(e.id) && (!lens || (lens.met(e.id) && lens.names(e).length > 0)))
      .sort((a, b) => (mentions[b.id] ?? 0) - (mentions[a.id] ?? 0) || a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1))
      .slice(0, limit)
      // The people a reader's own stories added are kept besides the book's most named, so a later story may meet them.
      .concat(lens ? [] : invented.flatMap((id) => (state.entities[id]?.status === "active" && state.entities[id].kind === kind ? [state.entities[id]] : [])))
      .map((e) => ({ bookName: e.name, name: lens ? lens.shown(e) : e.name, description: described(e.id, e.description) }));
  return { rating: state.rating ?? null, profile: cut(state.profile), voice: cut(state.voice), devices: cut(state.devices), rules: Object.values(cut(state.rules) as Record<string, unknown>), top };
}

interface CheckedSpeechPassage {
  address: string;
  text: string;
}

function checkedSpeechData(value: unknown, worldId: string, file: string): Record<string, CheckedSpeechPassage[]> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`invalid speech samples for world "${worldId}" in "${file}"`);
  const entries = Object.entries(value);
  if (!entries.length) throw new Error(`empty speech samples for world "${worldId}" in "${file}"`);
  for (const [name, passages] of entries) {
    if (
      !name.trim() ||
      !Array.isArray(passages) ||
      passages.length > 3 ||
      passages.some(
        (passage) =>
          !passage ||
          typeof passage !== "object" ||
          typeof passage.address !== "string" ||
          !passage.address.trim() ||
          typeof passage.text !== "string" ||
          !passage.text.trim() ||
          passage.text.trim().split(/\s+/u).length > 120,
      )
    ) {
      throw new Error(`invalid speech samples for "${name}" in world "${worldId}" at "${file}"`);
    }
  }
  return value as Record<string, CheckedSpeechPassage[]>;
}

function normalizeSpeech(text: string): string {
  return text
    .replace(/([*_])([^*_]+)\1/gu, "$2")
    .replace(/[“”]/gu, '"')
    .replace(/[‘’]/gu, "'")
    .replace(/[\u2010-\u2015\u2212]/gu, "-")
    .replace(/--+/gu, "-")
    .replace(/\s+/gu, " ")
    .trim();
}

/** Checked book dialogue loaded separately from world material, while the chapter writer holds its lease. */
export async function loadSpeechSamples(
  db: Db,
  worldId: string,
  seq: number | string | null | undefined,
  opts: { asOf?: string | null; readerWorldId?: string | null; readerWorldOps?: number | null },
): Promise<Map<string, string[]>> {
  const directory = process.env.STORY_SPEECH;
  if (directory === undefined) return new Map();
  const file = path.resolve(directory.trim() ? directory : ".", `${worldId}.json`);
  const fail = (reason: string) => new Error(`Speech samples for world "${worldId}" at "${file}": ${reason}`);
  if (!directory.trim()) throw fail("STORY_SPEECH is empty");
  let raw: string;
  try {
    raw = await readFile(file, "utf8");
  } catch (error) {
    throw fail(`cannot read file: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!raw.trim()) throw fail("file is empty");
  let value: unknown;
  try {
    value = JSON.parse(raw) as unknown;
  } catch {
    throw fail("file is malformed JSON");
  }
  const passages = checkedSpeechData(value, worldId, file);
  const addresses = [...new Set(Object.values(passages).flatMap((samples) => samples.map((sample) => sample.address)))];
  const rows = addresses.length
    ? await db
        .selectFrom("block")
        .select(["address", "text"])
        .where("address", "in", addresses)
        .execute()
        .catch((error: unknown) => {
          throw fail(`could not check sample paragraphs: ${error instanceof Error ? error.message : String(error)}`);
        })
    : [];
  const source = new Map(rows.map((row) => [row.address, row.text]));
  for (const [name, samples] of Object.entries(passages)) {
    for (const sample of samples) {
      const paragraph = source.get(sample.address);
      if (paragraph === undefined) throw fail(`sample for "${name}" references missing paragraph "${sample.address}"`);
      if (!normalizeSpeech(paragraph).includes(normalizeSpeech(sample.text))) {
        throw fail(`sample for "${name}" does not match paragraph "${sample.address}"`);
      }
    }
  }
  let lens: Awaited<ReturnType<typeof worldLens>> | null = null;
  if (opts.asOf) {
    if (seq == null) throw fail("a book cutoff needs the pinned world version");
    try {
      lens = await worldLens(db, {
        worldId,
        seq: Number(seq),
        asOf: opts.asOf,
        ...(opts.readerWorldId
          ? { readerWorldId: opts.readerWorldId, ...(opts.readerWorldOps == null ? {} : { readerWorldOps: opts.readerWorldOps }) }
          : {}),
      });
    } catch (error) {
      throw fail(`could not apply the book cutoff: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const found = new Map<string, string[]>();
  for (const [name, samples] of Object.entries(passages)) {
    const allowed = samples
      .filter((passage) => !lens || lens.wholly([passage.address]))
      .map((passage) => passage.text);
    if (allowed.length) found.set(name, allowed);
  }
  return found;
}

/**
 * A world's material at the seq a story pinned, or from the live projection for a story that pinned none. For a story that
 * begins at an entry seat, `asOf` is that seat's part of the book: nothing the book tells later is in the material.
 */
export async function loadWorldMaterial(db: Db, worldId: string, seq?: number | string | null, opts: { asOf?: string | null; readerWorldId?: string | null; readerWorldOps?: number | null; forStory?: string } = {}): Promise<WorldMaterial> {
  if (opts.asOf && seq == null) throw new Error("a world read as of a part of the book needs the pinned version of the world");
  if (opts.readerWorldId && seq == null) throw new Error("a reader's world is read on a pinned version of the world");
  const world = await db.selectFrom("world").select(["id", "name"]).where("id", "=", worldId).executeTakeFirstOrThrow();
  const source = seq == null ? await liveSource(db, worldId) : await snapshotSource(db, worldId, Number(seq), opts.asOf ?? undefined, opts.readerWorldId ?? undefined, opts.readerWorldOps ?? undefined);
  // The people the author keeps out of every story (Engine H4) are not offered to the planner.
  const kept = neverAppear(await namedLimits(db, worldId, seq));
  // The chapter writer of a story in a reader's world is also told what that reader's earlier stories left true of the people on stage.
  const earlier = opts.readerWorldId && opts.forStory && !opts.asOf ? await earlierLines(db, opts.readerWorldId, opts.forStory, opts.readerWorldOps ?? undefined) : {};
  const characters = (await source.top("character", CHARACTERS)).filter((c) => !kept.includes(c.name));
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
    rules: ((source.rules ?? []) as { text?: string; binding?: string }[]).flatMap((r) => (r.binding === "lore" && r.text ? [r.text] : [])),
    characters: characters.map(({ name, description }) => ({ name, description })),
    places: (await source.top("place", PLACES)).map(({ name, description }) => ({ name, description })),
    ...(Object.keys(earlier).length ? { earlier } : {}),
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

/**
 * A world's cadence read from its anchor line alone, at the seq a story pinned or (with none) from the live projection. A
 * story that begins at a seat has an anchor only where all of the anchor's own passages lie at or before the seat's part: the
 * cadence is measured over the whole of them.
 */
export async function loadCadence(db: Db, worldId: string, seq?: number | string | null, opts: { asOf?: string | null } = {}): Promise<Cadence | null> {
  const voice =
    seq == null
      ? (await db.selectFrom("world_profile").select("voice").where("world_id", "=", worldId).executeTakeFirst())?.voice
      : (await snapshotAt(db, worldId, Number(seq))).state.voice;
  const anchor = (voice as Record<string, { text?: string; passages?: string[] }> | undefined)?.[ANCHOR_ASPECT];
  if (!anchor?.text) return null;
  if (opts.asOf && seq != null) {
    const lens = await worldLens(db, { worldId, seq: Number(seq), asOf: opts.asOf });
    if (!lens.wholly(anchor.passages ?? [])) return null;
  }
  return parseCadence(anchor.text);
}
