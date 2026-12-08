import { z } from "zod";

export const OPERATION_SCHEMA_VERSION = 1;
export const ENTITY_KINDS = ["character", "place", "faction", "item"] as const;
export const NAME_MAX = 120;
export const DESCRIPTION_MAX = 200;

const name = z.string().trim().min(1).max(NAME_MAX);
const id = z.uuid();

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
  z.object({ kind: z.literal("entity.merge"), fromId: id, intoId: id }),
  z.object({ kind: z.literal("entity.retire"), entityId: id, reason: z.string().trim().min(1).max(DESCRIPTION_MAX) }),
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
