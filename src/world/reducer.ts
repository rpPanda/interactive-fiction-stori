// The world as a pure function of its log. No clock, no randomness, no I/O.

import { createHash } from "node:crypto";
import { scanText } from "@/src/safety/scan";
import { OperationBody, type Operation } from "./operations";

export interface EntityState {
  id: string;
  kind: string;
  name: string;
  description: string;
  aliases: string[];
  status: "active" | "merged" | "retired";
  mergedInto: string | null;
  sourceDivisions: string[];
}

export interface WorldState {
  seq: number;
  entities: Record<string, EntityState>;
  versions: { label: string; seq: number }[];
}

export class OperationRejected extends Error {}

export const emptyWorld = (): WorldState => ({ seq: 0, entities: {}, versions: [] });

const sortedUnique = (values: string[]) => [...new Set(values)].sort();

function checkText(...values: string[]) {
  for (const value of values) {
    const flags = scanText(value);
    if (flags.length) throw new OperationRejected(`text flagged (${flags.join(", ")}): ${value.slice(0, 60)}`);
  }
}

function activeEntity(state: WorldState, id: string): EntityState {
  const entity = state.entities[id];
  if (!entity) throw new OperationRejected(`unknown entity ${id}`);
  if (entity.status !== "active") throw new OperationRejected(`entity ${id} is ${entity.status}`);
  return entity;
}

/** Applies one operation. Throws OperationRejected when it is invalid in this state. Does not mutate its input. */
export function apply(state: WorldState, op: Operation): WorldState {
  if (op.seq !== state.seq + 1) throw new OperationRejected(`expected seq ${state.seq + 1}, got ${op.seq}`);
  const parsed = OperationBody.safeParse(op.body);
  if (!parsed.success) throw new OperationRejected(`invalid operation: ${parsed.error.message}`);
  const body = parsed.data;
  const entities = { ...state.entities };
  const versions = state.versions;
  const next = (changes: Partial<WorldState>): WorldState => ({ ...state, entities, versions, ...changes, seq: op.seq });

  switch (body.kind) {
    case "entity.add": {
      if (entities[body.entityId]) throw new OperationRejected(`entity ${body.entityId} exists`);
      checkText(body.name, body.description, ...body.aliases);
      entities[body.entityId] = {
        id: body.entityId,
        kind: body.entityKind,
        name: body.name,
        description: body.description,
        aliases: sortedUnique(body.aliases.filter((a) => a !== body.name)),
        status: "active",
        mergedInto: null,
        sourceDivisions: sortedUnique(body.sourceDivisions),
      };
      return next({});
    }
    case "entity.alias.add": {
      const entity = activeEntity(state, body.entityId);
      if (body.alias === entity.name || entity.aliases.includes(body.alias)) {
        throw new OperationRejected(`alias "${body.alias}" already on ${entity.id}`);
      }
      checkText(body.alias);
      entities[entity.id] = { ...entity, aliases: sortedUnique([...entity.aliases, body.alias]) };
      return next({});
    }
    case "entity.alias.remove": {
      const entity = activeEntity(state, body.entityId);
      if (!entity.aliases.includes(body.alias)) throw new OperationRejected(`alias "${body.alias}" not on ${entity.id}`);
      entities[entity.id] = { ...entity, aliases: entity.aliases.filter((a) => a !== body.alias) };
      return next({});
    }
    case "entity.rename": {
      const entity = activeEntity(state, body.entityId);
      if (body.name === entity.name) throw new OperationRejected("name unchanged");
      checkText(body.name);
      entities[entity.id] = {
        ...entity,
        name: body.name,
        aliases: sortedUnique([...entity.aliases.filter((a) => a !== body.name), entity.name]),
      };
      return next({});
    }
    case "entity.merge": {
      if (body.fromId === body.intoId) throw new OperationRejected("cannot merge an entity into itself");
      const from = activeEntity(state, body.fromId);
      const into = activeEntity(state, body.intoId);
      if (from.kind !== into.kind) throw new OperationRejected(`cannot merge a ${from.kind} into a ${into.kind}`);
      entities[into.id] = {
        ...into,
        aliases: sortedUnique([...into.aliases, from.name, ...from.aliases].filter((a) => a !== into.name)),
        sourceDivisions: sortedUnique([...into.sourceDivisions, ...from.sourceDivisions]),
      };
      entities[from.id] = { ...from, status: "merged", mergedInto: into.id };
      return next({});
    }
    case "entity.retire": {
      const entity = activeEntity(state, body.entityId);
      checkText(body.reason);
      entities[entity.id] = { ...entity, status: "retired" };
      return next({});
    }
    case "version.publish":
      return next({ versions: [...versions, { label: body.label, seq: op.seq }] });
  }
}

export function replay(ops: Operation[]): WorldState {
  return ops.reduce(apply, emptyWorld());
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, canonical((value as Record<string, unknown>)[k])]),
    );
  }
  return value;
}

export function stateHash(state: WorldState): string {
  return createHash("sha256").update(JSON.stringify(canonical(state))).digest("hex");
}
