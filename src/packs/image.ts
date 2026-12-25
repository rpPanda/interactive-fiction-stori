// What an image-style pack holds (plan/book-engine/g-art-and-vibe.md, G3): how a world's pictures are drawn, as data. The
// model is pinned and priced (src/llm/catalog.ts, prices.ts) and the request has a reserved ceiling, so a pack can only
// name a request the spend caps can hold. A world's kit names its pack (kit.pictures.style); src/plates/draw.ts reads it.
import { z } from "zod";
import { PIECE_KINDS, type PieceKind } from "@/lib/plate-prompt";
import { isOfferedImageModel } from "@/src/llm/catalog";
import { imageCeilingUsd } from "@/src/llm/prices";

/** The kinds of picture a style can draw: a place's, which every style may draw, and the pieces of G4 (headpiece, cameo, map, initial, and the bound edition's frontispiece). */
export const PICTURE_KINDS = ["place", ...PIECE_KINDS, "memory"] as const;
export type PictureKind = (typeof PICTURE_KINDS)[number];

/**
 * The size and quality each piece is drawn at, whatever the style: a kind's composition depends on its shape, and its
 * reserved ceiling (src/llm/prices.ts) on the size and quality. A place is drawn at the style's own.
 */
export const PIECE_SHAPES: Record<PieceKind, { size: string; quality: "low" | "medium" | "high" }> = {
  headpiece: { size: "1536x1024", quality: "low" }, // a band cut from the middle third
  cameo: { size: "1024x1024", quality: "low" },
  map: { size: "1536x1024", quality: "medium" },
  initial: { size: "1024x1024", quality: "low" },
  frontispiece: { size: "1024x1536", quality: "medium" }, // portrait: a tall page
};

export const ImagePack = z
  .strictObject({
    kind: z.literal("image"),
    id: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/, "a short lowercase id, such as plate-landscape"),
    version: z.number().int().min(1),
    label: z.string().trim().min(1).max(80),
    /** Only OpenAI draws pictures today: a second provider is a code change with its prices verified. */
    provider: z.literal("openai"),
    model: z.string().min(1).max(60),
    /** Width x height in pixels, as the Images API takes it. */
    size: z.string().regex(/^\d{3,4}x\d{3,4}$/, "a size such as 1536x1024"),
    quality: z.enum(["low", "medium", "high"]),
    /** The medium every picture of the style is in, added to the look's art direction; empty when the look's names it. */
    medium: z.string().trim().max(200),
    /** What no picture of the style shows, added to the picture rules. */
    avoid: z.array(z.string().trim().min(1).max(60)).max(8),
    /** Reference pictures, as R2 keys. No provider takes them yet, so a style that lists one waits for that. */
    references: z.array(z.string().regex(/^[a-z0-9][a-z0-9/_.-]{0,119}$/, "an R2 key")).max(4),
    kinds: z.array(z.enum(PICTURE_KINDS)).min(1),
  })
  .superRefine((p, ctx) => {
    if (!isOfferedImageModel(p.provider, p.model)) ctx.addIssue({ code: "custom", path: ["model"], message: `${p.model} is not an image model pinned and priced for ${p.provider} in src/llm/catalog.ts and prices.ts` });
    else if (imageCeilingUsd(p.model, p.size, p.quality) === null) ctx.addIssue({ code: "custom", path: ["size"], message: `${p.model} has no reserved ceiling for ${p.size} at ${p.quality} quality in src/llm/prices.ts` });
    if (new Set(p.kinds).size !== p.kinds.length) ctx.addIssue({ code: "custom", path: ["kinds"], message: "a kind is listed twice" });
    for (const kind of p.kinds) {
      if (kind === "place" || kind === "memory") continue;
      const { size, quality } = PIECE_SHAPES[kind];
      if (imageCeilingUsd(p.model, size, quality) === null) ctx.addIssue({ code: "custom", path: ["kinds"], message: `${p.model} has no reserved ceiling for a ${kind} (${size} at ${quality} quality) in src/llm/prices.ts` });
    }
  });
export type ImagePack = z.infer<typeof ImagePack>;
