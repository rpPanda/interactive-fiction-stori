import { z } from "zod";

export const OPERATION_SCHEMA_VERSION = 1;
export const ENTITY_KINDS = ["character", "place", "faction", "item"] as const;
export const NAME_MAX = 120;
export const DESCRIPTION_MAX = 200;
/** A profile line, a voice aspect or a device: a few sentences. */
export const TEXT_MAX = 800;
export const PASSAGES_MAX = 3;

/** What the world profile says, in this order. */
export const PROFILE_FIELDS = ["summary", "period", "setting", "socialOrder", "howItWorks", "genre", "rating"] as const;
/** How the book is told. Devices the book itself uses are listed separately. */
export const VOICE_ASPECTS = ["pointOfView", "tense", "rhythm", "diction"] as const;

/** How one character regards another, on four axes. */
export const AXES = ["trust", "affection", "respect", "fear"] as const;
export type Axis = (typeof AXES)[number];
/** Each axis's standings, as words, from lowest to highest. A standing is where one character stands toward another after a moment in the book. */
export const STANDINGS = {
  trust: ["distrusts", "doubts", "unsure", "trusts", "confides"],
  affection: ["hates", "dislikes", "indifferent", "fond", "loves"],
  respect: ["despises", "disdains", "accepts", "respects", "admires"],
  fear: ["unafraid", "uneasy", "afraid", "terrified"],
} as const satisfies Record<Axis, readonly string[]>;
export const QUOTE_MAX = 300;

const name = z
  .string()
  .trim()
  .min(1)
  .max(NAME_MAX)
  .regex(/[\p{L}\p{N}]/u, "a name needs at least one letter or digit");
const id = z.uuid();
/** Paragraph addresses, such as "pride-and-prejudice/3/p12". The write path checks they exist. */
const passages = z.array(z.string().regex(/^[^/\s]+\/[\d.]+\/p\d+$/)).max(PASSAGES_MAX);
const text = z.string().trim().max(TEXT_MAX);

export const EntitySnapshot = z.object({
  id,
  kind: z.enum(ENTITY_KINDS),
  name,
  description: z.string().max(DESCRIPTION_MAX),
  aliases: z.array(name),
  status: z.enum(["active", "merged", "retired"]),
  mergedInto: id.nullable(),
  sourceDivisions: z.array(z.string()),
});

export const Passaged = z.object({ text, passages });
export const DeviceSnapshot = z.object({ name, text, passages });

export const Standing = z.discriminatedUnion("axis", [
  z.object({ axis: z.literal("trust"), word: z.enum(STANDINGS.trust) }),
  z.object({ axis: z.literal("affection"), word: z.enum(STANDINGS.affection) }),
  z.object({ axis: z.literal("respect"), word: z.enum(STANDINGS.respect) }),
  z.object({ axis: z.literal("fear"), word: z.enum(STANDINGS.fear) }),
]);
export type Standing = z.infer<typeof Standing>;

/**
 * One moment that shows how `fromId` regards `towardId`: the standing it leaves on each axis it shows.
 * `at` is the part of the book it happens in (a division address); passages, when given, lie inside it.
 */
export const InteractionSnapshot = z.object({
  fromId: id,
  towardId: id,
  at: z.string().regex(/^[^/\s]+\/[\d.]+$/),
  summary: z.string().trim().min(1).max(DESCRIPTION_MAX),
  standings: z.array(Standing).min(1).max(AXES.length),
  passages,
  quote: z.string().trim().max(QUOTE_MAX),
  certainty: z.enum(["stated", "implied"]),
});
export type InteractionSnapshot = z.infer<typeof InteractionSnapshot>;

/** One piece of world state as it was before and after an operation; null where it did not exist. */
export const StateChange = z.discriminatedUnion("part", [
  z.object({ part: z.literal("entity"), key: id, before: EntitySnapshot.nullable(), after: EntitySnapshot.nullable() }),
  z.object({ part: z.literal("profile"), key: z.enum(PROFILE_FIELDS), before: Passaged.nullable(), after: Passaged.nullable() }),
  z.object({ part: z.literal("voice"), key: z.enum(VOICE_ASPECTS), before: Passaged.nullable(), after: Passaged.nullable() }),
  z.object({ part: z.literal("device"), key: id, before: DeviceSnapshot.nullable(), after: DeviceSnapshot.nullable() }),
  z.object({ part: z.literal("interaction"), key: id, before: InteractionSnapshot.nullable(), after: InteractionSnapshot.nullable() }),
]);

export type StateChange = z.infer<typeof StateChange>;

export const OperationBody = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("entity.add"),
    entityId: id,
    entityKind: z.enum(ENTITY_KINDS),
    name,
    description: z.string().trim().max(DESCRIPTION_MAX),
    aliases: z.array(name),
    /** Division addresses where the entity was found. Common-noun aliases only count there. */
    sourceDivisions: z.array(z.string().min(1)),
  }),
  z.object({ kind: z.literal("entity.alias.add"), entityId: id, alias: name }),
  z.object({ kind: z.literal("entity.alias.remove"), entityId: id, alias: name }),
  z.object({ kind: z.literal("entity.rename"), entityId: id, name }),
  z.object({ kind: z.literal("entity.describe"), entityId: id, description: z.string().trim().max(DESCRIPTION_MAX) }),
  z.object({ kind: z.literal("entity.merge"), fromId: id, intoId: id }),
  /** Moves some of an entity's names to a new entity of the same kind. */
  z.object({
    kind: z.literal("entity.split"),
    fromId: id,
    newEntityId: id,
    name,
    aliases: z.array(name),
    description: z.string().trim().max(DESCRIPTION_MAX),
  }),
  z.object({ kind: z.literal("entity.retire"), entityId: id, reason: z.string().trim().min(1).max(DESCRIPTION_MAX) }),
  z.object({ kind: z.literal("entity.restore"), entityId: id }),
  z.object({ kind: z.literal("world.profile.set"), field: z.enum(PROFILE_FIELDS), text, passages }),
  z.object({ kind: z.literal("world.voice.set"), aspect: z.enum(VOICE_ASPECTS), text, passages }),
  z.object({ kind: z.literal("world.device.set"), deviceId: id, name, text, passages }),
  z.object({ kind: z.literal("world.device.remove"), deviceId: id }),
  z.object({ kind: z.literal("relationship.interact"), interactionId: id, ...InteractionSnapshot.shape }),
  /** Replaces an interaction whole: who, which way, where, what it shows. */
  z.object({ kind: z.literal("relationship.revise"), interactionId: id, ...InteractionSnapshot.shape }),
  z.object({ kind: z.literal("relationship.remove"), interactionId: id }),
  /** Puts back what operation `seq` changed. Applies only while that state is still current. */
  z.object({ kind: z.literal("undo"), seq: z.number().int().positive(), changes: z.array(StateChange).min(1) }),
  z.object({ kind: z.literal("version.publish"), label: z.string().trim().min(1).max(NAME_MAX) }),
]);

export type OperationBody = z.infer<typeof OperationBody>;

export interface Operation {
  id: string;
  seq: number;
  body: OperationBody;
  layer: "extracted" | "curator";
  actor: string;
  proposalId: string | null;
}
