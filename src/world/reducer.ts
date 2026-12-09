// The world as a pure function of its log. No clock, no randomness, no I/O.

import { createHash } from "node:crypto";
import { scanText } from "@/src/safety/scan";
import { AXES, OperationBody, type InteractionSnapshot, type Operation, type StateChange } from "./operations";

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

/** A line of the world profile or voice: what it says and the passages behind it. */
export interface Passaged {
  text: string;
  passages: string[];
}

export interface Device extends Passaged {
  name: string;
}

export interface WorldState {
  seq: number;
  entities: Record<string, EntityState>;
  profile: Record<string, Passaged>;
  voice: Record<string, Passaged>;
  devices: Record<string, Device>;
  interactions: Record<string, Interaction>;
  versions: { label: string; seq: number }[];
}

export type Interaction = InteractionSnapshot;

export class OperationRejected extends Error {}

export const emptyWorld = (): WorldState => ({ seq: 0, entities: {}, profile: {}, voice: {}, devices: {}, interactions: {}, versions: [] });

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
  const passaged = (text: string, passages: string[], was?: Passaged): Passaged => {
    checkText(text);
    const line = { text, passages: [...new Set(passages)] };
    if (was && same(was, line)) throw new OperationRejected("nothing changed");
    return line;
  };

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
    case "entity.describe": {
      const entity = activeEntity(state, body.entityId);
      if (body.description === entity.description) throw new OperationRejected("description unchanged");
      checkText(body.description);
      entities[entity.id] = { ...entity, description: body.description };
      return next({});
    }
    case "entity.split": {
      const from = activeEntity(state, body.fromId);
      if (entities[body.newEntityId]) throw new OperationRejected(`entity ${body.newEntityId} exists`);
      const missing = body.aliases.filter((a) => !from.aliases.includes(a));
      if (missing.length) throw new OperationRejected(`not names of ${from.name}: ${missing.join(", ")}`);
      if (body.name === from.name || body.aliases.includes(from.name)) {
        throw new OperationRejected(`${from.name} keeps its own name; rename it first`);
      }
      checkText(body.name, body.description, ...body.aliases);
      const moved = new Set([body.name, ...body.aliases]);
      entities[from.id] = { ...from, aliases: from.aliases.filter((a) => !moved.has(a)) };
      entities[body.newEntityId] = {
        id: body.newEntityId,
        kind: from.kind,
        name: body.name,
        description: body.description,
        aliases: sortedUnique(body.aliases.filter((a) => a !== body.name)),
        status: "active",
        mergedInto: null,
        sourceDivisions: from.sourceDivisions,
      };
      return next({});
    }
    case "entity.retire": {
      const entity = activeEntity(state, body.entityId);
      checkText(body.reason);
      entities[entity.id] = { ...entity, status: "retired" };
      return next({});
    }
    case "entity.restore": {
      const entity = entities[body.entityId];
      if (!entity) throw new OperationRejected(`unknown entity ${body.entityId}`);
      if (entity.status !== "retired") throw new OperationRejected(`entity ${entity.id} is ${entity.status}, not retired`);
      entities[entity.id] = { ...entity, status: "active" };
      return next({});
    }
    case "world.profile.set":
      return next({ profile: { ...state.profile, [body.field]: passaged(body.text, body.passages, state.profile[body.field]) } });
    case "world.voice.set":
      return next({ voice: { ...state.voice, [body.aspect]: passaged(body.text, body.passages, state.voice[body.aspect]) } });
    case "world.device.set": {
      checkText(body.name);
      const was = state.devices[body.deviceId];
      const line = passaged(body.text, body.passages, was?.name === body.name ? was : undefined);
      return next({ devices: { ...state.devices, [body.deviceId]: { name: body.name, ...line } } });
    }
    case "world.device.remove": {
      if (!state.devices[body.deviceId]) throw new OperationRejected(`unknown device ${body.deviceId}`);
      const devices = { ...state.devices };
      delete devices[body.deviceId];
      return next({ devices });
    }
    case "relationship.interact": {
      if (state.interactions[body.interactionId]) throw new OperationRejected(`interaction ${body.interactionId} exists`);
      return next({ interactions: { ...state.interactions, [body.interactionId]: interaction(state, body) } });
    }
    case "relationship.revise": {
      const was = state.interactions[body.interactionId];
      if (!was) throw new OperationRejected(`unknown interaction ${body.interactionId}`);
      const line = interaction(state, body);
      if (same(was, line)) throw new OperationRejected("nothing changed");
      return next({ interactions: { ...state.interactions, [body.interactionId]: line } });
    }
    case "relationship.remove": {
      if (!state.interactions[body.interactionId]) throw new OperationRejected(`unknown interaction ${body.interactionId}`);
      const interactions = { ...state.interactions };
      delete interactions[body.interactionId];
      return next({ interactions });
    }
    case "undo":
      return next(undoChanges(state, body.seq, body.changes));
    case "version.publish":
      return next({ versions: [...versions, { label: body.label, seq: op.seq }] });
  }
}

/** The entity an ID now stands for, following merges; null when it is unknown or retired. */
export function resolveEntity(state: WorldState, id: string): string | null {
  const seen = new Set<string>();
  let entity = state.entities[id];
  while (entity?.status === "merged" && entity.mergedInto && !seen.has(entity.id)) {
    seen.add(entity.id);
    entity = state.entities[entity.mergedInto];
  }
  return entity?.status === "active" ? entity.id : null;
}

/**
 * An interaction as stored: between two characters, each axis once and in a fixed order, passages inside its part.
 * Its parties keep the IDs they were recorded with; they are checked as the active characters those IDs now stand for,
 * so a moment revised after a merge still follows an undo of that merge.
 */
function interaction(state: WorldState, body: InteractionSnapshot): Interaction {
  const party = (id: string) => {
    const resolved = resolveEntity(state, id);
    if (!resolved) throw new OperationRejected(`entity ${id} is not an active entity`);
    return state.entities[resolved];
  };
  const from = party(body.fromId);
  const toward = party(body.towardId);
  if (from.kind !== "character" || toward.kind !== "character") throw new OperationRejected("a relationship is between two characters");
  if (from.id === toward.id) throw new OperationRejected("a relationship needs two different characters");
  const axes = body.standings.map((s) => s.axis);
  if (new Set(axes).size !== axes.length) throw new OperationRejected("each axis may appear once");
  const outside = body.passages.filter((p) => !p.startsWith(`${body.at}/`) && !p.startsWith(`${body.at}.`));
  if (outside.length) throw new OperationRejected(`passages outside ${body.at}: ${outside.join(", ")}`);
  checkText(body.summary, body.quote);
  return {
    fromId: body.fromId,
    towardId: body.towardId,
    at: body.at,
    summary: body.summary,
    standings: [...body.standings].sort((a, b) => AXES.indexOf(a.axis) - AXES.indexOf(b.axis)),
    passages: [...new Set(body.passages)],
    quote: body.quote,
    certainty: body.certainty,
  };
}

type Part = StateChange["part"];
const PARTS: Record<Part, "entities" | "profile" | "voice" | "devices" | "interactions"> = {
  entity: "entities",
  profile: "profile",
  voice: "voice",
  device: "devices",
  interaction: "interactions",
};
const same = (a: unknown, b: unknown) => JSON.stringify(canonical(a ?? null)) === JSON.stringify(canonical(b ?? null));

/** Puts each piece back as it was before operation `seq`, if it is still as that operation left it. */
function undoChanges(state: WorldState, seq: number, changes: StateChange[]): Partial<WorldState> {
  if (seq >= state.seq + 1) throw new OperationRejected(`operation ${seq} has not happened`);
  const out: Partial<WorldState> = {};
  for (const change of changes) {
    const name = PARTS[change.part];
    const record = { ...((out[name] ?? state[name]) as Record<string, unknown>) };
    if (!same(record[change.key], change.after)) {
      throw new OperationRejected(`${change.part} ${change.key} changed after operation ${seq}`);
    }
    if (change.part === "entity" && change.before && change.before.id !== change.key) throw new OperationRejected("snapshot does not match its key");
    if (change.before === null) delete record[change.key];
    else record[change.key] = change.before;
    (out as Record<string, unknown>)[name] = record;
  }
  // An entity others are merged into cannot disappear from under them.
  const entities = out.entities ?? state.entities;
  for (const e of Object.values(entities)) {
    if (e.mergedInto && !entities[e.mergedInto]) {
      throw new OperationRejected(`entity ${e.id} is merged into it; undo that merge first`);
    }
  }
  for (const i of Object.values(out.interactions ?? state.interactions)) {
    if (!entities[i.fromId] || !entities[i.towardId]) throw new OperationRejected("an interaction names it; remove that first");
  }
  return out;
}

/** What a later check expects to find unchanged: each piece as it was before an edit. */
export type Expected = Pick<StateChange, "part" | "key" | "before">;

/** The first piece that no longer matches what was expected, as "entity <id>" or "profile period"; null when all match. */
export function firstChanged(state: WorldState, expected: Expected[]): string | null {
  for (const e of expected) {
    const record = state[PARTS[e.part]] as Record<string, unknown>;
    if (!same(record[e.key], e.before)) return `${e.part} ${e.key}`;
  }
  return null;
}

/** What changed between two states, piece by piece: the material for an undo. */
export function diffStates(before: WorldState, after: WorldState): StateChange[] {
  const changes: StateChange[] = [];
  for (const [part, name] of Object.entries(PARTS) as [Part, (typeof PARTS)[Part]][]) {
    const a = before[name] as Record<string, unknown>;
    const b = after[name] as Record<string, unknown>;
    for (const key of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
      if (!same(a[key], b[key])) changes.push({ part, key, before: a[key] ?? null, after: b[key] ?? null } as StateChange);
    }
  }
  return changes;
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

/** A short fingerprint of one piece of state, for a form to prove it was made from what is still there. */
export function snapshotToken(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(canonical(value ?? null))).digest("hex").slice(0, 16);
}

/** A moment's fingerprint: its record and the characters it stands for now, which a merge or its undo can change. */
export function interactionToken(state: WorldState, id: string): string {
  const i = state.interactions[id];
  return snapshotToken(i ? { i, parties: [resolveEntity(state, i.fromId), resolveEntity(state, i.towardId)] } : null);
}

export function stateHash(state: WorldState): string {
  return createHash("sha256").update(JSON.stringify(canonical(state))).digest("hex");
}
