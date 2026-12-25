// The visual brief (plan/book-engine/g-art-and-vibe.md, G6): for one part or chapter, which pictures to draw and the direction
// of each (place, hour, weather, mood). The art sub-agent will propose one and the showrunner commit it with the act plan
// (Engine E); this is the data they will use and the code that checks it and turns it into draws. Nothing in a brief is free
// text: places are ids of the world's, characters are names from the plan's cast, and hour, weather and mood are closed lists,
// so a brief cannot ask for a face, a caption or anything the rules forbid; code still checks the rating, the kinds the
// world's image style draws and what each kind's cap leaves before anything is drawn. Frontispieces are not in a brief: code
// draws them from the ending (frontispiece.ts).
import { z } from "zod";
import { DIRECTION_MOODS, HOURS, RATING_MOODS, WEATHERS, type PieceKind } from "@/lib/plate-prompt";
import type { Db } from "@/src/db";
import type { PictureKind } from "@/src/packs/image";
import { worldContext, spend, type DrawReport } from "@/src/plates/draw";
import { ceilingOfKind, KIND_CAP_USD } from "@/src/plates/kinds";
import { drawPieces, wantPiece, type PieceRequest } from "@/src/plates/pieces";
import { MAP_PLACES_MAX } from "@/src/plates/map";
import { RATINGS, type Rating } from "@/src/world/operations";
import { readiness } from "@/src/world/ready";
import { publishedPin } from "@/src/world/snapshot";

export const BRIEF_KINDS = ["headpiece", "cameo", "map", "initial"] as const satisfies readonly PieceKind[];
/** The most pictures one part or chapter's brief may ask for. */
export const BRIEF_PIECES_MAX = 4;

const Direction = z.strictObject({ hour: z.enum(HOURS).optional(), weather: z.enum(WEATHERS).optional(), mood: z.enum(DIRECTION_MOODS).optional() });

export const BriefPiece = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("headpiece"), place: z.uuid(), direction: Direction.optional() }),
  /** A character of the plan's cast, by name: the picture is a silhouette, so all it is told is the character's public part. */
  z.strictObject({ kind: z.literal("cameo"), character: z.string().trim().min(1).max(80), direction: Direction.optional() }),
  z.strictObject({ kind: z.literal("map"), places: z.array(z.uuid()).min(2).max(MAP_PLACES_MAX).optional(), direction: Direction.optional() }),
  z.strictObject({ kind: z.literal("initial"), letter: z.string().regex(/^\p{Lu}$/u, "one capital letter") }),
]);
export type BriefPiece = z.infer<typeof BriefPiece>;

export const VisualBrief = z
  .strictObject({
    part: z.number().int().positive().optional(),
    chapter: z.number().int().positive().optional(),
    /** The rating the brief was written for: never looser than the world's. */
    rating: z.enum(RATINGS),
    pieces: z.array(BriefPiece).max(BRIEF_PIECES_MAX),
  })
  .refine((b) => b.part !== undefined || b.chapter !== undefined, { message: "a visual brief is for a part or a chapter" });
export type VisualBrief = z.infer<typeof VisualBrief>;

/** What the no-face rule forbids a brief to ask for, in whatever field. */
export const FACE = /\b(faces?|facial|portraits?|likeness(?:es)?|features|eyes?|smil\w+|frown\w*|expressions?|resembl\w+|looks? like|photograph\w*|photo)\b/i;

export const LOOSENESS: Record<Rating, number> = { everyone: 0, teens: 1, adults: 2 };

export interface BriefBudget {
  /** What the kind's cap leaves for the site's keys. */
  leftUsd: number;
  /** The most one request of the kind costs. */
  ceilingUsd: number;
}

export interface BriefContext {
  /** The world's rating now. */
  rating: Rating;
  /** The kinds the world's image style draws. */
  kinds: readonly PictureKind[];
  /** The ids of the world's places. */
  places: ReadonlySet<string>;
  /** The plan's cast. */
  cast: { name: string; part: string }[];
  budget: Partial<Record<PictureKind, BriefBudget>>;
}

const money = (usd: number) => `$${usd.toFixed(2)}`;

/**
 * Whether a brief may be drawn: its shape, the no-face rule, the rating, the kinds the style draws, that what it names is in
 * the world and the cast, and that each kind's pictures, at their ceilings, fit under what the kind's cap leaves. Returns the
 * brief and no problems, or every problem, in plain words. A pure function; the caller supplies what the cap leaves.
 */
export function checkVisualBrief(input: unknown, ctx: BriefContext): { brief: VisualBrief | null; problems: string[] } {
  const problems: string[] = [];
  // The brief carries names of characters; those are not read for the rule, which is about what is asked of a picture.
  const asked = JSON.stringify(input, (key, value) => (key === "character" ? "" : value)) ?? "";
  if (FACE.test(asked)) problems.push("the no-face rule: no picture may be asked for a face, a portrait, a likeness or an expression; a figure is a silhouette");
  const parsed = VisualBrief.safeParse(input);
  if (!parsed.success) {
    problems.push(...parsed.error.issues.map((i) => `${i.path.join(".") || "the brief"}: ${i.message}`));
    return { brief: null, problems };
  }
  const brief = parsed.data;
  if (LOOSENESS[brief.rating] > LOOSENESS[ctx.rating]) problems.push(`the brief is written for the ${brief.rating} rating, which is looser than the world's ${ctx.rating}`);
  const counts = new Map<PictureKind, number>();
  brief.pieces.forEach((piece, i) => {
    const at = `pieces.${i}`;
    counts.set(piece.kind, (counts.get(piece.kind) ?? 0) + 1);
    if (!ctx.kinds.includes(piece.kind)) problems.push(`${at}: the world's image style does not draw a ${piece.kind}`);
    if ("direction" in piece && piece.direction?.mood && !RATING_MOODS[ctx.rating].includes(piece.direction.mood)) problems.push(`${at}: a ${piece.direction.mood} picture does not suit a world rated ${ctx.rating}`);
    if (piece.kind === "headpiece" && !ctx.places.has(piece.place)) problems.push(`${at}: the world has no such place`);
    if (piece.kind === "map" && piece.places?.some((p) => !ctx.places.has(p))) problems.push(`${at}: the world has no such place`);
    if (piece.kind === "cameo" && !ctx.cast.some((c) => c.name === piece.character)) problems.push(`${at}: ${piece.character} is not in the cast`);
  });
  for (const [kind, n] of counts) {
    const budget = ctx.budget[kind];
    if (!budget) problems.push(`${kind}: no cap is known for it, so none is drawn`);
    else if (n * budget.ceilingUsd > budget.leftUsd + 1e-9) problems.push(`${kind}: ${n} would cost up to ${money(n * budget.ceilingUsd)}; the cap leaves ${money(Math.max(budget.leftUsd, 0))}`);
  }
  return { brief: problems.length ? null : brief, problems };
}

/** A checked brief as draw requests: what the plates pipeline is asked for, in the brief's order. Pure. */
export function briefRequests(brief: VisualBrief, cast: { name: string; part: string }[]): PieceRequest[] {
  return brief.pieces.flatMap((p): PieceRequest[] => {
    switch (p.kind) {
      case "headpiece":
        return [{ kind: "headpiece", placeId: p.place, direction: p.direction }];
      case "cameo": {
        const who = cast.find((c) => c.name === p.character);
        return who ? [{ kind: "cameo", character: { key: who.name, about: who.part }, direction: p.direction }] : [];
      }
      case "map":
        return [{ kind: "map", placeIds: p.places, direction: p.direction }];
      case "initial":
        return [{ kind: "initial", letter: p.letter }];
    }
  });
}

/**
 * Checks a world's visual brief against the world, its style and what each cap leaves, then draws what it asks for through the
 * plates pipeline (one picture at a time under each kind's cap and reservation; one already drawn is not drawn again). Nothing
 * is drawn when the check has a problem. Runs as whoever pays, like any draw: wrap it in asOwner for a reader's key.
 */
export async function drawVisualBrief(
  db: Db,
  worldId: string,
  input: unknown,
  cast: { name: string; part: string }[],
  options: { seq?: number | null; dir?: string; apiKey?: string; fetch?: typeof fetch } = {},
): Promise<{ problems: string[]; report: DrawReport | null }> {
  const { rating } = await readiness(db, worldId);
  const pin = options.seq === undefined ? await publishedPin(db, worldId) : options.seq;
  const context = rating ? await worldContext(db, worldId, pin) : null;
  if (!rating || !context) return { problems: ["the world has no rating or no readable look"], report: null };
  const budget: BriefContext["budget"] = {};
  for (const kind of BRIEF_KINDS) budget[kind] = { leftUsd: KIND_CAP_USD[kind] - (await spend(db, kind)), ceilingUsd: ceilingOfKind(kind, context.style) };
  const { brief, problems } = checkVisualBrief(input, { rating, kinds: context.style.kinds, places: new Set(context.places.map((p) => p.id)), cast, budget });
  if (!brief) return { problems, report: null };
  const wanted = (await Promise.all(briefRequests(brief, cast).map((r) => wantPiece(db, { id: worldId, rating }, r, pin)))).flatMap((w) => (w ? [w] : []));
  return { problems: [], report: await drawPieces(db, wanted, { dir: options.dir, apiKey: options.apiKey, fetch: options.fetch }) };
}
