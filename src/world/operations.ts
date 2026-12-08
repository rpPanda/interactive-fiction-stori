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

/** One piece of world state as it was before and after an operation; null where it did not exist. */
export const StateChange = z.discriminatedUnion("part", [
  z.object({ part: z.literal("entity"), key: id, before: EntitySnapshot.nullable(), after: EntitySnapshot.nullable() }),
  z.object({ part: z.literal("profile"), key: z.enum(PROFILE_FIELDS), before: Passaged.nullable(), after: Passaged.nullable() }),
  z.object({ part: z.literal("voice"), key: z.enum(VOICE_ASPECTS), before: Passaged.nullable(), after: Passaged.nullable() }),
  z.object({ part: z.literal("device"), key: id, before: DeviceSnapshot.nullable(), after: DeviceSnapshot.nullable() }),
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
