// A reviewer's decisions, written by name, turned into curator-layer operations against a world's current state.
import { z } from "zod";
import { ENTITY_KINDS, type OperationBody } from "./operations";
import type { WorldState } from "./reducer";

const Ref = z.object({ kind: z.enum(ENTITY_KINDS), name: z.string().min(1) });

export const CurationFile = z.object({
  work: z.string(),
  reviewer: z.string().min(1),
  decisions: z.array(
    z.discriminatedUnion("action", [
      z.object({ action: z.literal("merge"), from: Ref, into: Ref, why: z.string().min(1) }),
      z.object({ action: z.literal("rename"), entity: Ref, to: z.string().min(1), why: z.string().min(1) }),
      z.object({ action: z.literal("removeAlias"), entity: Ref, alias: z.string().min(1), why: z.string().min(1) }),
    ]),
  ),
});

export type CurationFile = z.infer<typeof CurationFile>;

/** Finds the one active entity of that kind and name. Throws when there is none or more than one. */
function resolve(state: WorldState, ref: z.infer<typeof Ref>): string {
  const matches = Object.values(state.entities).filter((e) => e.status === "active" && e.kind === ref.kind && e.name === ref.name);
  if (matches.length !== 1) throw new Error(`${ref.kind} "${ref.name}": ${matches.length} active entities match`);
  return matches[0].id;
}

/** Resolves each decision against the state as it stands before that decision. */
export function curationOperations(state: WorldState, file: CurationFile, apply: (s: WorldState, body: OperationBody) => WorldState) {
  const bodies: OperationBody[] = [];
  let current = state;
  for (const d of file.decisions) {
    const body: OperationBody =
      d.action === "merge"
        ? { kind: "entity.merge", fromId: resolve(current, d.from), intoId: resolve(current, d.into) }
        : d.action === "rename"
          ? { kind: "entity.rename", entityId: resolve(current, d.entity), name: d.to }
          : { kind: "entity.alias.remove", entityId: resolve(current, d.entity), alias: d.alias };
    current = apply(current, body);
    bodies.push(body);
  }
  return bodies;
}
