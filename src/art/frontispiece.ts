// The frontispiece of a bound edition (plan/book-engine/g-art-and-vibe.md, G7; plan/reading-ui-upgrade.md, UI-7): a silhouette of
// the protagonist that carries what happened, in the look's medium, drawn once per edition when the story ends. What it
// shows comes from a closed list of marks and postures, chosen by code from the ending's tone, how much the choices cost
// and the facts the protagonist knows of their own life that the story has established (a mourning band, a ring, a scar):
// the model is told those phrases and nothing a story's text said, and never a face. It is never a stat, a count or a
// verdict, and no word of it says who won or lost. Paid like a cover: by the reader's own key when they have one, else the
// site's, under the frontispiece cap (src/plates/kinds.ts). Server code only.
import type { Db } from "@/src/db";
import { drawnPiece, drawPieces, failedDraws, wantPiece } from "@/src/plates/pieces";
import { isDrawn } from "@/src/plates/files";
import { styleAt, styleRef } from "@/src/plates/style";
import { randomUUID } from "node:crypto";
import { atLimit, type DrawReport } from "@/src/plates/draw";
import { interiorOff } from "@/src/story/experience";
import { reckoning, StoryClosed, type StoryState } from "@/src/story/state";
import { loadStory } from "@/src/story/store";
import { readiness } from "@/src/world/ready";
import type { EndingTone } from "@/lib/story";

/** A frontispiece is drawn once; if two tries have failed, a story's reader is not asked for more. */
export const FRONTISPIECE_TRIES = 2;
const ALT_MAX = 300;

/** How the figure stands, by how the story ended. Never "won" or "lost": a posture, not a verdict. */
const POSTURE: Record<EndingTone, { draw: string; say: string }> = {
  hopeful: { draw: "standing upright, one hand a little raised, coat open", say: "standing upright, one hand a little raised" },
  bittersweet: { draw: "standing still, head a little bowed, hands at the sides", say: "standing still, head a little bowed" },
  dark: { draw: "standing alone, shoulders drawn in, coat collar turned up", say: "standing alone, shoulders drawn in" },
};

/** What the choices cost shows only as wear on the figure's clothes. */
const WEAR = [
  { from: 3, draw: "a torn sleeve and a worn, mended coat", say: "a torn sleeve and a worn coat" },
  { from: 1, draw: "clothes a little worn at the cuffs", say: "clothes a little worn" },
];

/**
 * What the figure may wear or carry, from the facts about the protagonist's own life. Each mark is drawn and said in
 * words of its own here; the fact is only matched, never copied. Earlier in the list wins when more than two match.
 */
export const MARKS: readonly { id: string; draw: string; say: string; when: RegExp }[] = [
  { id: "mourning", draw: "a black mourning band on one sleeve", say: "a black mourning band on one sleeve", when: /\b(funeral|buried|burial|grave|widow(?:ed)?|mourning|mourns?|mourned|late (?:husband|wife|father|mother|brother|sister)|(?:father|mother|husband|wife|brother|sister|friend) (?:had )?died|lost (?:a |their |his |her )?(?:father|mother|husband|wife|brother|sister|child))\b/i },
  { id: "scar", draw: "a long scar across the back of one hand", say: "a scar across one hand", when: /\b(scar|scarred|wounded|stabbed|slashed|burn(?:ed|t) (?:hand|arm))\b/i },
  { id: "ring", draw: "a ring on one hand", say: "a ring on one hand", when: /\b(ring|engaged|engagement|betrothed|wedding|married|marriage)\b/i },
  { id: "locket", draw: "a locket on a chain at the neck", say: "a locket on a chain", when: /\b(locket|keepsake)\b/i },
  { id: "bandage", draw: "one hand bound in a bandage", say: "one hand bandaged", when: /\b(bandag\w+|sling|splint)\b/i },
  { id: "stick", draw: "a walking stick held in one hand", say: "a walking stick", when: /\b(walking[- ]stick|cane|limp(?:ed|ing)?)\b/i },
  { id: "key", draw: "a key held at the side", say: "a key held at the side", when: /\b(key|keys)\b/i },
  { id: "case", draw: "a small travelling case at the feet", say: "a small travelling case", when: /\b(satchel|trunk|suitcase|portmanteau|valise)\b/i },
];

/** The most marks the figure bears. */
export const MARKS_MAX = 2;

const TITLES = new Set(["mr", "mrs", "ms", "miss", "dr", "sir", "lady", "lord", "inspector", "captain", "mme", "st", "rev", "col"]);
const tokens = (text: string): string[] => text.toLowerCase().match(/\p{L}+/gu) ?? [];

/** Whether a fact's subject is the protagonist: every word of it (but a title) is a word of the protagonist's name. */
function isProtagonist(subject: string, protagonist: string): boolean {
  const words = tokens(subject).filter((w) => !TITLES.has(w));
  const mine = new Set(tokens(protagonist));
  return words.length > 0 && words.every((w) => mine.has(w));
}

export interface FrontispieceBrief {
  tone: EndingTone;
  /** What the figure is drawn with: a posture, wear if the choices cost, and up to MARKS_MAX marks. Phrases from this file only. */
  details: string[];
  /** The same said for a screen reader, the picture's alt text. */
  alt: string;
}

/**
 * The frontispiece of a story that has ended, or null while it has not. A pure function of the story's log: the tone the
 * ending came to, the costs paid (as wear), and the established facts about the protagonist that a mark matches.
 */
export function frontispieceBrief(state: StoryState): FrontispieceBrief | null {
  if (!state.plan || !state.settings || !state.ending) return null;
  const { tone, costs } = reckoning(state);
  const posture = POSTURE[tone as EndingTone];
  const wear = WEAR.find((w) => costs.length >= w.from);
  const lives = Object.values(state.facts)
    .filter((f) => f.knownToProtagonist && f.kind !== "belief" && f.retiredIn === null && (!f.says || f.confirmed) && isProtagonist(f.subject, state.settings!.protagonist.name))
    .map((f) => f.text);
  const marks = MARKS.filter((m) => lives.some((t) => m.when.test(t))).slice(0, MARKS_MAX);
  return {
    tone: tone as EndingTone,
    details: [posture.draw, ...(wear ? [wear.draw] : []), ...marks.map((m) => m.draw)],
    alt: `A silhouette of the story’s protagonist, ${[posture.say, ...(wear ? [wear.say] : []), ...marks.map((m) => m.say)].join(", ")}.`.slice(0, ALT_MAX),
  };
}

const rowOf = (db: Db, storyId: string) => db.selectFrom("story").select(["world_id", "world_seq", "key_owner", "reader_id", "art_token"]).where("id", "=", storyId).executeTakeFirst();

/**
 * The key the story's pictures are kept and served under: a random id of its own, stored on the story, never the story's id, so an
 * address (/plates/<world>/<token>.frontispiece...) gives nothing away and is authorised as the story is (app/plates). Made the first
 * time a picture of the story is wanted; two makers at once get the same one.
 */
async function makeArtToken(db: Db, storyId: string): Promise<string> {
  const made = await db.updateTable("story").set({ art_token: randomUUID() }).where("id", "=", storyId).where("art_token", "is", null).returning("art_token").executeTakeFirst();
  return made?.art_token ?? (await db.selectFrom("story").select("art_token").where("id", "=", storyId).executeTakeFirstOrThrow()).art_token!;
}

/**
 * Draws the story's frontispiece once it has ended, if its world's image style draws one and it has none yet, under the
 * frontispiece cap, as the caller's payer (run it as the story's key owner, as a cover is: src/story/service.ts). Draws
 * nothing for a story still being read, a story under the old rules, a world with no rating, or a story whose draws have
 * failed twice. Never throws for a story that simply has nothing to draw.
 */
export async function drawFrontispiece(db: Db, storyId: string, options: { dir?: string; apiKey?: string; fetch?: typeof fetch; capUsd?: number } = {}): Promise<DrawReport | null> {
  if (await interiorOff(db, storyId)) return null;
  const story = await rowOf(db, storyId);
  if (!story) return null;
  const state = await loadStory(db, storyId).catch((e: unknown) => {
    if (e instanceof StoryClosed) return null;
    throw e;
  });
  const brief = state && frontispieceBrief(state);
  const { rating } = await readiness(db, story.world_id);
  if (!brief || !rating) return null;
  const seq = story.world_seq === null ? null : Number(story.world_seq);
  const style = await styleAt(db, story.world_id, seq);
  if (!style.kinds.includes("frontispiece")) return null;
  const token = story.art_token ?? (await makeArtToken(db, storyId));
  if (await isDrawn(story.world_id, token, options.dir, styleRef(style), "frontispiece")) return null;
  if ((await failedDraws(db, story.world_id, "frontispiece", token)) >= FRONTISPIECE_TRIES) return null;
  const want = await wantPiece(db, { id: story.world_id, rating }, { kind: "frontispiece", artToken: token, details: brief.details, alt: brief.alt }, seq);
  return want ? drawPieces(db, [want], options) : null;
}

export interface Frontispiece {
  src: string;
  alt: string;
}

/**
 * The story's frontispiece as the bound page shows it: `shown` when it is drawn, in the style its world asked for as the
 * story pinned it, and fit for the world's rating now; else null (the page shows none). `pending` when it is not drawn yet
 * but may be (the style draws one, it has not failed twice and no limit stops it: the frontispiece cap on the site's keys, or the
 * monthly limit of the reader's own key), so the page reads the story again for a while; a limit reached is no frontispiece. Reads
 * files and the database, never a model; a store that cannot answer is no frontispiece.
 */
export async function frontispieceFor(db: Db, storyId: string, dir?: string): Promise<{ shown: Frontispiece | null; pending: boolean }> {
  const none = { shown: null, pending: false };
  if (await interiorOff(db, storyId)) return none;
  try {
    const story = await rowOf(db, storyId);
    if (!story) return none;
    const { rating } = await readiness(db, story.world_id);
    if (!rating) return none;
    const style = await styleAt(db, story.world_id, story.world_seq === null ? null : Number(story.world_seq));
    if (!style.kinds.includes("frontispiece")) return none;
    const found = story.art_token ? await drawnPiece(story.world_id, story.art_token, "frontispiece", styleRef(style), rating, dir) : null;
    if (!found) {
      const failed = story.art_token ? await failedDraws(db, story.world_id, "frontispiece", story.art_token) : 0;
      return { shown: null, pending: failed < FRONTISPIECE_TRIES && !(await atLimit(db, { keyOwner: story.key_owner, readerId: story.reader_id }, "frontispiece", style)) };
    }
    const alt = found.record.alt;
    return { shown: { src: found.src, alt: typeof alt === "string" && alt.trim() ? alt.slice(0, ALT_MAX) : "A silhouette of the story’s protagonist." }, pending: false };
  } catch {
    return none;
  }
}
