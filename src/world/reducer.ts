// The world as a pure function of its log. No clock, no randomness, no I/O.

import { createHash } from "node:crypto";
import { checkKit, checkKitForSave, checkLookForSave, isKit, kitFromLook, kitTexts, VARIABLES, type Kit } from "@/lib/kit";
import { checkLook } from "@/lib/look";
import { scanText } from "@/src/safety/scan";
import { checkTags } from "@/src/story/tags";
import {
  ANCHOR_ASPECT,
  AXES,
  CORE_LINKS,
  SHEET_FIELDS,
  OperationBody,
  PASSAGES_MAX,
  type EventSnapshot,
  type FactSnapshot,
  type InteractionSnapshot,
  type KnowledgeSnapshot,
  type LinkTypeDef,
  type NameLists,
  type Operation,
  type PairStanding,
  type Rating,
  type InvariantSnapshot,
  type RuleSnapshot,
  type SeatSnapshot,
  type SeedSnapshot,
  type SheetSnapshot,
  type SituationSnapshot,
  type TensionSnapshot,
  type TitleDesk,
  type VibeBrief,
  type WorldControls,
  type WorldLook,
  type StateChange,
  FIRMNESS_CANONS,
  standingKey,
} from "./operations";
import { tidyControls } from "./controls";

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
  /** Link types this world declared, beyond the core ones every world has. */
  links: Record<string, LinkTypeDef>;
  facts: Record<string, FactSnapshot>;
  events: Record<string, EventSnapshot>;
  knowledge: Record<string, KnowledgeSnapshot>;
  rules: Record<string, RuleSnapshot>;
  /** Each entity's sheet, by entity ID: field to line. */
  sheets: Record<string, SheetSnapshot>;
  seats: Record<string, SeatSnapshot>;
  tensions: Record<string, TensionSnapshot>;
  /** For each event, the earlier events it depends on. */
  dependencies: Record<string, string[]>;
  invariants: Record<string, InvariantSnapshot>;
  /** Disguises: persona ID to the ID of the character who wears it. */
  personas: Record<string, string>;
  /** Kept under one key so an undo can put it back like any other piece. */
  look: Partial<Record<"look", WorldLook>>;
  /**
   * The vibe brief the kit drafter reads (`kit.brief.set`). Left out until one is set, so a world that never had one keeps
   * its hash; one of StateChange's parts, so an undo takes it back.
   */
  brief?: Partial<Record<"brief", VibeBrief>>;
  /**
   * The author's rating for the world, and whether they called it ready for a story. Left out until set, so a world that
   * never used them keeps its hash, and outside StateChange's parts, so no undo can put them back.
   */
  rating?: Rating;
  ready?: true;
  /**
   * The entities whose page the author called right ("This is them"). Left out until one is, so a world that never used
   * it keeps its hash; unlike the rating it is one of StateChange's parts, so an undo takes a check back.
   */
  checked?: Record<string, true>;
  /**
   * Material the builder proposes for the author to review (Engine I): native situations, story seeds and the judged standings
   * of major pairs (by `standingKey`). Each is left out until the first is set, so a world that never had one keeps its hash, and
   * each is one of StateChange's parts, so an undo takes it back.
   */
  situations?: Record<string, SituationSnapshot>;
  seeds?: Record<string, SeedSnapshot>;
  standings?: Record<string, PairStanding>;
  /**
   * The names the book's characters carry (`world.names.set`). Left out until mined, so a world that never had them keeps
   * its hash; outside StateChange's parts, so an undo does not put it back, and a re-mine replaces it whole.
   */
  names?: NameLists;
  /**
   * The author's defaults and limits for the world (`world.controls.set`) and what they decided of each title (`title.desk.set`,
   * by the title's plan id). Left out until set, so a world that never used them keeps its hash, and outside StateChange's
   * parts, so no undo can put them back.
   */
  controls?: WorldControls;
  desk?: Record<string, TitleDesk>;
  /** Published versions, oldest first: `seq` is the operation that published it, `of` the earlier version it publishes again (a rollback). */
  versions: { label: string; seq: number; of?: number }[];
}

export type Interaction = InteractionSnapshot;

export class OperationRejected extends Error {}

export const emptyWorld = (): WorldState => ({
  seq: 0,
  entities: {},
  profile: {},
  voice: {},
  devices: {},
  interactions: {},
  links: {},
  facts: {},
  events: {},
  knowledge: {},
  rules: {},
  sheets: {},
  seats: {},
  tensions: {},
  dependencies: {},
  invariants: {},
  personas: {},
  look: {},
  versions: [],
});

/** A link type by name: the core ones, then the world's own. */
export const linkType = (state: WorldState, name: string): LinkTypeDef | undefined =>
  Object.hasOwn(CORE_LINKS, name) ? CORE_LINKS[name] : Object.hasOwn(state.links, name) ? state.links[name] : undefined;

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
  return applyWithFloor(state, op, false);
}

/** Applies a new operation with the current save floor. Replay deliberately uses `apply` and its original floor. */
export function applyNew(state: WorldState, op: Operation): WorldState {
  return applyWithFloor(state, op, true);
}

function applyWithFloor(state: WorldState, op: Operation, saveFloor: boolean): WorldState {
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
      const merged = next({});
      checkPersonas(merged);
      return merged;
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
      if (Object.entries(state.personas).some(([p, w]) => [resolveEntity(state, p), resolveEntity(state, w)].includes(entity.id))) {
        throw new OperationRejected(`${entity.name} is in a disguise; end the disguise first`);
      }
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
    case "entity.check": {
      const entity = activeEntity(state, body.entityId);
      if (state.checked?.[entity.id]) throw new OperationRejected("nothing changed");
      return next({ checked: { ...state.checked, [entity.id]: true } });
    }
    case "world.profile.set":
      return next({ profile: { ...state.profile, [body.field]: passaged(body.text, body.passages, state.profile[body.field]) } });
    case "world.voice.set":
      if (body.aspect !== ANCHOR_ASPECT && body.passages.length > PASSAGES_MAX) throw new OperationRejected(`a voice line cites at most ${PASSAGES_MAX} passages`);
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
    case "vocab.declare": {
      const links = { ...state.links };
      for (const { name, ...def } of body.links) {
        if (linkType(state, name) || links[name]) throw new OperationRejected(`link ${name} is already declared`);
        checkText(def.label);
        links[name] = { ...def, from: [...new Set(def.from)].sort(), to: [...new Set(def.to)].sort() };
      }
      return next({ links });
    }
    case "fact.state":
    case "fact.revise": {
      const { kind, factId, ...snapshot } = body;
      return next({ facts: putRecord(state.facts, factId, fact(state, snapshot), kind === "fact.revise", "fact") });
    }
    case "fact.remove":
      return next({ facts: dropRecord(state.facts, body.factId, "fact") });
    case "event.add":
    case "event.revise": {
      const { kind, eventId, ...snapshot } = body;
      return next({ events: putRecord(state.events, eventId, event(state, eventId, snapshot), kind === "event.revise", "event") });
    }
    case "event.remove": {
      if (Object.values(state.events).some((e) => e.after === body.eventId)) throw new OperationRejected("another event is placed after it; move that first");
      // Its dependencies go with it, both ways, in the same operation, so undoing the removal brings them back.
      const dependencies: Record<string, string[]> = {};
      for (const [e, on] of Object.entries(state.dependencies)) {
        if (e === body.eventId) continue;
        const kept = on.filter((d) => d !== body.eventId);
        if (kept.length) dependencies[e] = kept;
      }
      return next({ events: dropRecord(state.events, body.eventId, "event"), dependencies });
    }
    case "knowledge.record":
    case "knowledge.revise": {
      const { kind, knowledgeId, ...snapshot } = body;
      return next({ knowledge: putRecord(state.knowledge, knowledgeId, knowing(state, snapshot), kind === "knowledge.revise", "knowledge") });
    }
    case "knowledge.remove":
      return next({ knowledge: dropRecord(state.knowledge, body.knowledgeId, "knowledge") });
    case "world.rule.set": {
      checkText(body.text);
      const line = { text: body.text, binding: body.binding, passages: [...new Set(body.passages)] };
      const ruleId = body.ruleId;
      if (state.rules[ruleId] && same(state.rules[ruleId], line)) throw new OperationRejected("nothing changed");
      return next({ rules: { ...state.rules, [ruleId]: line } });
    }
    case "world.rule.remove":
      return next({ rules: dropRecord(state.rules, body.ruleId, "rule") });
    case "batch": {
      // Each part applies in turn to the state the one before left; one refusal refuses the whole decision.
      let inner: WorldState = { ...next({}), seq: state.seq };
      for (const part of body.bodies) inner = applyWithFloor(inner, { ...op, seq: inner.seq + 1, body: part }, saveFloor);
      return { ...inner, seq: op.seq };
    }
    case "sheet.set": {
      const entity = activeEntity(state, body.entityId);
      if (!(SHEET_FIELDS[entity.kind as keyof typeof SHEET_FIELDS] as readonly string[]).includes(body.field)) {
        throw new OperationRejected(`a ${entity.kind}'s sheet has no ${body.field}`);
      }
      const sheet = { ...(state.sheets[entity.id] ?? {}) };
      if (!body.text) {
        if (!sheet[body.field]) throw new OperationRejected("nothing changed");
        delete sheet[body.field];
      } else {
        sheet[body.field] = passaged(body.text, body.passages, sheet[body.field]);
      }
      const sheets = { ...state.sheets };
      if (Object.keys(sheet).length) sheets[entity.id] = sheet;
      else delete sheets[entity.id];
      return next({ sheets });
    }
    case "seat.set": {
      const { seatId, role, at, text, meets, passages } = body;
      const seat = { role, at, text, meets, passages };
      seat.meets.forEach((m) => party(state, m, ["character"]));
      checkText(seat.role, seat.text);
      const value = { ...seat, meets: [...new Set(seat.meets)], passages: [...new Set(seat.passages)] };
      return next({ seats: putRecord(state.seats, seatId, value, !!state.seats[seatId], "seat") });
    }
    case "seat.remove":
      return next({ seats: dropRecord(state.seats, body.seatId, "seat") });
    case "tension.set": {
      const { tensionId, nature, parties, stake, trigger, from, passages } = body;
      const tension = { nature, parties, stake, trigger, from, passages };
      tension.parties.forEach((p) => party(state, p));
      checkText(tension.stake, tension.trigger);
      const value = { ...tension, parties: [...new Set(tension.parties)], passages: [...new Set(tension.passages)] };
      return next({ tensions: putRecord(state.tensions, tensionId, value, !!state.tensions[tensionId], "tension") });
    }
    case "tension.remove":
      return next({ tensions: dropRecord(state.tensions, body.tensionId, "tension") });
    case "situation.add":
    case "situation.revise": {
      const { kind, situationId, ...snapshot } = body;
      snapshot.present.forEach((p) => party(state, p, ["character"]));
      if (!snapshot.passages.length) throw new OperationRejected("a situation cites at least one paragraph of the book");
      checkText(snapshot.name, snapshot.setting, snapshot.shape, ...snapshot.roles);
      const value = { ...snapshot, present: [...new Set(snapshot.present)], roles: [...new Set(snapshot.roles)], passages: [...new Set(snapshot.passages)] };
      return next({ situations: putRecord(state.situations ?? {}, situationId, value, kind === "situation.revise", "situation") });
    }
    case "situation.remove":
      return next({ situations: dropRecord(state.situations ?? {}, body.situationId, "situation") });
    case "seed.add":
    case "seed.revise": {
      const { kind, seedId, ...snapshot } = body;
      snapshot.entities.forEach((e) => party(state, e));
      const held = (what: string, ids: string[], records: Record<string, unknown>) => {
        for (const x of ids) if (!records[x]) throw new OperationRejected(`unknown ${what} ${x}`);
        return [...new Set(ids)];
      };
      const facts = held("fact", snapshot.facts, state.facts);
      const events = held("event", snapshot.events, state.events);
      const knowledge = held("knowledge", snapshot.knowledge, state.knowledge);
      const tensions = held("tension", snapshot.tensions, state.tensions);
      if (facts.length + events.length + knowledge.length + tensions.length < 2) throw new OperationRejected("a seed rests on at least two records of the world");
      checkText(snapshot.premise);
      const value = { ...snapshot, entities: [...new Set(snapshot.entities)], facts, events, knowledge, tensions, passages: [...new Set(snapshot.passages)] };
      return next({ seeds: putRecord(state.seeds ?? {}, seedId, value, kind === "seed.revise", "seed") });
    }
    case "seed.remove":
      return next({ seeds: dropRecord(state.seeds ?? {}, body.seedId, "seed") });
    case "standing.set": {
      const snapshot = { fromId: body.fromId, towardId: body.towardId, standings: body.standings, arc: body.arc, moments: body.moments, status: body.status };
      const [from, toward] = [party(state, snapshot.fromId, ["character"]), party(state, snapshot.towardId, ["character"])];
      if (from.id === toward.id) throw new OperationRejected("a standing is between two different characters");
      const axes = snapshot.standings.map((s) => s.axis);
      if (new Set(axes).size !== axes.length) throw new OperationRejected("each axis may appear once");
      for (const m of snapshot.moments) {
        const moment = state.interactions[m];
        if (!moment) throw new OperationRejected(`unknown moment ${m}`);
        if (resolveEntity(state, moment.fromId) !== from.id || resolveEntity(state, moment.towardId) !== toward.id) throw new OperationRejected("a standing cites only moments between its own pair, in its own direction");
      }
      checkText(snapshot.arc);
      const key = standingKey(snapshot.fromId, snapshot.towardId);
      const value = { ...snapshot, standings: [...snapshot.standings].sort((a, b) => AXES.indexOf(a.axis) - AXES.indexOf(b.axis)), moments: [...new Set(snapshot.moments)] };
      const was = state.standings?.[key];
      if (was && same(was, value)) throw new OperationRejected("nothing changed");
      return next({ standings: { ...(state.standings ?? {}), [key]: value } });
    }
    case "standing.remove":
      return next({ standings: dropRecord(state.standings ?? {}, standingKey(body.fromId, body.towardId), "standing") });
    case "event.depend": {
      if (!state.events[body.eventId]) throw new OperationRejected(`unknown event ${body.eventId}`);
      const on = [...new Set(body.on)].sort();
      for (const e of on) if (!state.events[e]) throw new OperationRejected(`unknown event ${e}`);
      const dependencies = { ...state.dependencies };
      if (on.length) dependencies[body.eventId] = on;
      else delete dependencies[body.eventId];
      // Dependencies must not loop.
      const seen = new Set<string>();
      const visit = (e: string, path: Set<string>): void => {
        if (path.has(e)) throw new OperationRejected("those dependencies make a loop");
        if (seen.has(e)) return;
        seen.add(e);
        for (const d of dependencies[e] ?? []) visit(d, new Set([...path, e]));
      };
      visit(body.eventId, new Set());
      if (same(state.dependencies[body.eventId] ?? null, dependencies[body.eventId] ?? null)) throw new OperationRejected("nothing changed");
      return next({ dependencies });
    }
    case "world.invariant.set": {
      const { invariantId, text, confirmed, passages } = body;
      const inv = { text, confirmed, passages };
      checkText(inv.text);
      const value = { ...inv, passages: [...new Set(inv.passages)] };
      return next({ invariants: putRecord(state.invariants, invariantId, value, !!state.invariants[invariantId], "invariant") });
    }
    case "world.invariant.remove":
      return next({ invariants: dropRecord(state.invariants, body.invariantId, "invariant") });
    case "look.set": {
      const { problems } = isKit(body.look)
        ? saveFloor
          ? checkKitForSave(body.look)
          : checkKit(body.look)
        : saveFloor
          ? checkLookForSave(body.look)
          : checkLook(body.look);
      if (problems.length) throw new OperationRejected(`the look fails its checks: ${problems.map((p) => p.message).join("; ")}`);
      checkText(...(isKit(body.look) ? kitTexts(body.look) : [body.look.name, body.look.plate.direction]), body.source);
      const value = { look: body.look, source: body.source };
      if (same(state.look.look, value)) throw new OperationRejected("nothing changed");
      return next({ look: { look: value } });
    }
    case "kit.set": {
      const problems = (saveFloor ? checkKitForSave(body.kit) : checkKit(body.kit)).problems;
      if (problems.length) throw new OperationRejected(`the kit fails its checks: ${problems.map((p) => `${p.field}: ${p.message}`).join("; ")}`);
      checkText(...kitTexts(body.kit), body.source);
      const value = { look: body.kit, source: body.source };
      if (same(state.look.look, value)) throw new OperationRejected("nothing changed");
      return next({ look: { look: value } });
    }
    case "kit.lock": {
      const current = state.look.look;
      if (!current) throw new OperationRejected("a world needs a look before a variable can be locked");
      if (!VARIABLES.some((v) => v.path === body.path)) throw new OperationRejected(`${body.path} is not a variable a lock can open`);
      const kit: Kit = isKit(current.look) ? current.look : kitFromLook(current.look);
      if (body.lock === "fixed" && !(isKit(current.look) && body.path in current.look.locks)) throw new OperationRejected("nothing changed");
      const locks = { ...kit.locks };
      if (body.lock === "fixed") delete locks[body.path];
      else locks[body.path] = body.lock;
      const locked = { ...kit, locks };
      const problems = (saveFloor ? checkKitForSave(locked) : checkKit(locked)).problems;
      if (problems.length) throw new OperationRejected(`the lock fails its checks: ${problems.map((p) => `${p.field}: ${p.message}`).join("; ")}`);
      const value = { look: locked, source: current.source };
      if (same(current, value)) throw new OperationRejected("nothing changed");
      return next({ look: { look: value } });
    }
    case "kit.brief.set": {
      if (body.brief) checkText(body.brief.text, ...(body.brief.era ? [body.brief.era] : []), ...body.brief.references);
      if (same(state.brief?.brief, body.brief)) throw new OperationRejected("nothing changed");
      const after = next({ brief: body.brief ? { brief: body.brief } : {} });
      // Left out again, not empty, so a world whose brief was taken back hashes as it did before it had one.
      if (!body.brief) delete after.brief;
      return after;
    }
    case "world.names.set": {
      const { masculine, feminine, unmarked } = body.given;
      checkText(...masculine, ...feminine, ...unmarked, ...body.surnames);
      const names = { given: { masculine: sortedUnique(masculine), feminine: sortedUnique(feminine), unmarked: sortedUnique(unmarked) }, surnames: sortedUnique(body.surnames) };
      if (same(state.names, names)) throw new OperationRejected("nothing changed");
      return next({ names });
    }
    case "world.rating.set":
      if (state.rating === body.rating) throw new OperationRejected("nothing changed");
      return next({ rating: body.rating });
    case "world.ready":
      if (state.ready) throw new OperationRejected("nothing changed");
      if (!state.rating) throw new OperationRejected("a world needs a rating before it is ready for a story");
      if (!state.look.look) throw new OperationRejected("a world needs a look before it is ready for a story");
      return next({ ready: true });
    case "world.unready": {
      if (!state.ready) throw new OperationRejected("the world is not marked ready for a story");
      const after = next({});
      // Left out again, not set to false, so a world taken off the shelf hashes as it did before it was ready.
      delete after.ready;
      return after;
    }
    case "world.discovery.set":
    case "world.rename":
    case "world.rename.undo":
      return next({});
    case "world.controls.set": {
      // What is left empty is left out, so a world's controls hash the same however the form said "nothing".
      const kept = tidyControls(body.controls);
      for (const l of kept.limits ?? []) party(state, l.entityId, ["character"]);
      if (kept.intentions) checkText(kept.intentions.text, ...(kept.intentions.acts ?? []).map((n) => n.note));
      const allowed = kept.firmness ? FIRMNESS_CANONS[kept.firmness] : null;
      if (allowed && kept.canon && !allowed.includes(kept.canon)) throw new OperationRejected("the default closeness to the book is one that the firmness chosen does not allow");
      if (same(state.controls, Object.keys(kept).length ? kept : undefined)) throw new OperationRejected("nothing changed");
      const after = next({});
      if (Object.keys(kept).length) after.controls = kept;
      else delete after.controls;
      return after;
    }
    case "title.desk.set": {
      const { planId, desk } = body;
      const kept = desk && (desk.status || desk.copy || desk.tags) ? desk : undefined;
      if (kept?.copy) checkText(kept.copy.blurb, kept.copy.stakes);
      if (kept?.tags && (!state.rating || !checkTags(kept.tags, state.rating))) {
        throw new OperationRejected("those tags do not fit the world's rating and tag rules");
      }
      if (same(state.desk?.[planId], kept)) throw new OperationRejected("nothing changed");
      const after = next({});
      const rest = { ...(state.desk ?? {}) };
      if (kept) rest[planId] = kept;
      else delete rest[planId];
      if (Object.keys(rest).length) after.desk = rest;
      else delete after.desk;
      return after;
    }
    case "entity.persona": {
      // Set and clear the disguise of whatever the persona ID now stands for: every mapping that resolves to it.
      const persona = party(state, body.personaId, ["character"]);
      const personas = Object.fromEntries(Object.entries(state.personas).filter(([p]) => resolveEntity(state, p) !== persona.id));
      const had = Object.keys(personas).length !== Object.keys(state.personas).length;
      if (body.wearerId === null) {
        if (!had) throw new OperationRejected("nothing changed");
        return next({ personas });
      }
      const wearer = party(state, body.wearerId, ["character"]);
      if (persona.id === wearer.id) throw new OperationRejected("a persona is worn by someone else");
      if (resolveForFacts(state, persona.id) === wearer.id && had) throw new OperationRejected("nothing changed");
      personas[persona.id] = wearer.id;
      const after = next({ personas });
      checkPersonas(after);
      return after;
    }
    case "undo": {
      const after = next(undoChanges(state, body.seq, body.changes));
      if (after.checked && !Object.keys(after.checked).length) delete after.checked;
      for (const name of ["situations", "seeds", "standings"] as const) if (after[name] && !Object.keys(after[name]!).length) delete after[name];
      if (after.brief && !Object.keys(after.brief).length) delete after.brief;
      if (after.ready && !after.look.look) throw new OperationRejected("the look cannot be taken away from a world that is ready for a story");
      checkPersonas(after);
      return after;
    }
    case "version.publish": {
      // An ordinary publish is always accepted here, as it was before rollbacks: replay must read every log ever written.
      // That a new one adds nothing is checked when it is admitted (publishRefusal).
      if (body.of === undefined) return next({ versions: [...versions, { label: body.label, seq: op.seq }] });
      const target = versions.find((v) => v.seq === body.of);
      if (!target || target.of !== undefined) throw new OperationRejected(`operation ${body.of} did not publish a version`);
      if (target.seq === inUseVersion(state)) throw new OperationRejected("that version is already the one in use");
      return next({ versions: [...versions, { label: body.label, seq: op.seq, of: target.seq }] });
    }
  }
}

/** The seq of the version stories pin to: the latest publication's own, or for a rollback the earlier version it publishes again; null before the first. */
export function inUseVersion(state: Pick<WorldState, "versions">): number | null {
  const latest = state.versions[state.versions.length - 1];
  return latest ? (latest.of ?? latest.seq) : null;
}

/**
 * Why a new `version.publish` may not be admitted, in the author's words, or null. A rule of admission, not of the reducer:
 * a log written before it may hold two ordinary publishes in a row, and still replays. Run under the world's lock (a guard
 * of applyEdits), against the state the publish would follow.
 */
export function publishRefusal(state: WorldState, body: { of?: number }): string | null {
  return body.of === undefined && inUseVersion(state) === state.seq ? "Nothing has changed since the version in use was published." : null;
}

/** The entity an ID now stands for, following merges; null when it is unknown or retired. */
export function resolveEntity(state: Pick<WorldState, "entities">, id: string): string | null {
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

/** A record added (`revise` false: refused if it exists) or replaced whole (`revise` true: refused if missing or unchanged). */
function putRecord<T>(records: Record<string, T>, id: string, value: T, revise: boolean, what: string): Record<string, T> {
  if (!revise && records[id]) throw new OperationRejected(`${what} ${id} exists`);
  if (revise && !records[id]) throw new OperationRejected(`unknown ${what} ${id}`);
  if (revise && same(records[id], value)) throw new OperationRejected("nothing changed");
  return { ...records, [id]: value };
}

function dropRecord<T>(records: Record<string, T>, id: string, what: string): Record<string, T> {
  if (!records[id]) throw new OperationRejected(`unknown ${what} ${id}`);
  const out = { ...records };
  delete out[id];
  return out;
}

/** An entity a record names, as the active entity it stands for now. */
function party(state: WorldState, id: string, kinds?: readonly string[]) {
  const resolved = resolveEntity(state, id);
  if (!resolved) throw new OperationRejected(`entity ${id} is not an active entity`);
  const entity = state.entities[resolved];
  if (kinds && !kinds.includes(entity.kind)) throw new OperationRejected(`${entity.name} is a ${entity.kind}, not a ${kinds.join(" or ")}`);
  return entity;
}

function inPart(at: string, passages: string[]) {
  const outside = passages.filter((p) => !p.startsWith(`${at}/`) && !p.startsWith(`${at}.`));
  if (outside.length) throw new OperationRejected(`passages outside ${at}: ${outside.join(", ")}`);
  return [...new Set(passages)];
}

/** A fact whose link is declared and fits what it joins: a place cannot be married. */
function fact(state: WorldState, f: FactSnapshot): FactSnapshot {
  const type = linkType(state, f.link);
  if (!type) throw new OperationRejected(`link ${f.link} is not declared`);
  const subject = party(state, f.subjectId, type.from);
  const object = party(state, f.objectId, type.to);
  if (subject.id === object.id) throw new OperationRejected("a fact needs two different entities");
  if (f.says) party(state, f.says, ["character"]);
  if (f.toldBy) {
    if (f.says) throw new OperationRejected("a claim has a speaker; only a fact has a teller");
    party(state, f.toldBy, ["character"]);
  }
  checkText(f.note, f.quote);
  // A fact found in several parts keeps evidence from each, so its passages may lie beyond the part where it starts.
  return { ...f, passages: [...new Set(f.passages)] };
}

function event(state: WorldState, id: string, e: EventSnapshot): EventSnapshot {
  const participants = [...new Set(e.participants)];
  participants.forEach((p) => party(state, p));
  if (e.placeId) party(state, e.placeId, ["place"]);
  if (e.after) {
    if (e.after === id) throw new OperationRejected("an event cannot follow itself");
    if (!state.events[e.after]) throw new OperationRejected(`unknown event ${e.after}`);
    // Placing it after another must not make a loop.
    for (let cursor: string | null = e.after, hops = 0; cursor; cursor = state.events[cursor]?.after ?? null, hops++) {
      if (cursor === id || hops > 10_000) throw new OperationRejected("that order makes a loop");
    }
  }
  checkText(e.summary, e.quote);
  return { ...e, participants, passages: inPart(e.at, e.passages) };
}

function knowing(state: WorldState, k: KnowledgeSnapshot): KnowledgeSnapshot {
  party(state, k.whoId, ["character"]);
  if (k.otherId) {
    if (resolveEntity(state, k.otherId) === resolveEntity(state, k.whoId)) throw new OperationRejected("someone reveals or conceals to another");
    party(state, k.otherId, ["character"]);
  }
  checkText(k.what, k.quote);
  return { ...k, passages: inPart(k.at, k.passages) };
}

type Part = StateChange["part"];
type RecordName =
  | "entities"
  | "profile"
  | "voice"
  | "devices"
  | "interactions"
  | "links"
  | "facts"
  | "events"
  | "knowledge"
  | "rules"
  | "sheets"
  | "seats"
  | "tensions"
  | "dependencies"
  | "invariants"
  | "situations"
  | "seeds"
  | "standings"
  | "personas"
  | "checked"
  | "brief"
  | "look";
const PARTS: Record<Part, RecordName> = {
  entity: "entities",
  profile: "profile",
  voice: "voice",
  device: "devices",
  interaction: "interactions",
  link: "links",
  fact: "facts",
  event: "events",
  knowledge: "knowledge",
  rule: "rules",
  sheet: "sheets",
  seat: "seats",
  tension: "tensions",
  dependency: "dependencies",
  invariant: "invariants",
  situation: "situations",
  seed: "seeds",
  standing: "standings",
  persona: "personas",
  check: "checked",
  brief: "brief",
  look: "look",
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
  // Nothing may be left naming an entity, event or link type that the undo takes away.
  const named = [
    ...Object.values(out.interactions ?? state.interactions).flatMap((i) => [i.fromId, i.towardId]),
    ...Object.values(out.facts ?? state.facts).flatMap((f) => [f.subjectId, f.objectId, ...(f.says ? [f.says] : [])]),
    ...Object.values(out.events ?? state.events).flatMap((e) => [...e.participants, ...(e.placeId ? [e.placeId] : [])]),
    ...Object.values(out.knowledge ?? state.knowledge).flatMap((k) => [k.whoId, ...(k.otherId ? [k.otherId] : [])]),
    ...Object.keys(out.sheets ?? state.sheets),
    ...Object.values(out.seats ?? state.seats).flatMap((s) => s.meets),
    ...Object.values(out.tensions ?? state.tensions).flatMap((t) => t.parties),
    ...Object.values(out.situations ?? state.situations ?? {}).flatMap((s) => s.present),
    ...Object.values(out.seeds ?? state.seeds ?? {}).flatMap((s) => s.entities),
    ...Object.values(out.standings ?? state.standings ?? {}).flatMap((s) => [s.fromId, s.towardId]),
    ...Object.entries(out.personas ?? state.personas).flat(),
    ...Object.keys(out.checked ?? state.checked ?? {}),
  ];
  if (named.some((id) => !entities[id])) throw new OperationRejected("a moment, fact, event or piece of knowledge names it; remove that first");
  const events = out.events ?? state.events;
  if (Object.values(events).some((e) => e.after && !events[e.after])) throw new OperationRejected("another event is placed after it; move that first");
  // Putting an order back must not make a loop with orders set since.
  for (const id of Object.keys(events)) {
    for (let cursor = events[id].after, hops = 0; cursor; cursor = events[cursor]?.after ?? null, hops++) {
      if (cursor === id || hops > Object.keys(events).length) throw new OperationRejected("that would put events in a loop; change the later order first");
    }
  }
  const dependencies = out.dependencies ?? state.dependencies;
  if (Object.entries(dependencies).some(([e, on]) => !events[e] || on.some((d) => !events[d]))) throw new OperationRejected("an event depends on it; change that first");
  // Putting dependencies back must not make a loop with ones set since.
  const visiting = new Set<string>();
  const done = new Set<string>();
  const visit = (e: string): void => {
    if (done.has(e)) return;
    if (visiting.has(e)) throw new OperationRejected("that would make events depend on each other in a loop; change the later dependency first");
    visiting.add(e);
    for (const d of dependencies[e] ?? []) visit(d);
    visiting.delete(e);
    done.add(e);
  };
  Object.keys(dependencies).forEach(visit);
  const links = out.links ?? state.links;
  if (Object.values(out.facts ?? state.facts).some((f) => !Object.hasOwn(CORE_LINKS, f.link) && !Object.hasOwn(links, f.link))) throw new OperationRejected("a fact uses that link; remove it first");
  return out;
}

/** What a later check expects to find unchanged: each piece as it was before an edit. */
export type Expected = Pick<StateChange, "part" | "key" | "before">;

/** The first piece that no longer matches what was expected, as "entity <id>" or "profile period"; null when all match. */
export function firstChanged(state: WorldState, expected: Expected[]): string | null {
  for (const e of expected) {
    const record = (state[PARTS[e.part]] ?? {}) as Record<string, unknown>;
    if (!same(record[e.key], e.before)) return `${e.part} ${e.key}`;
  }
  return null;
}

/** What changed between two states, piece by piece: the material for an undo. */
export function diffStates(before: WorldState, after: WorldState): StateChange[] {
  const changes: StateChange[] = [];
  for (const [part, name] of Object.entries(PARTS) as [Part, (typeof PARTS)[Part]][]) {
    const a = (before[name] ?? {}) as Record<string, unknown>;
    const b = (after[name] ?? {}) as Record<string, unknown>;
    if (a === b) continue;
    // The reducer shares every record an operation leaves alone, so only records that are not the same object are compared in depth.
    const moved = new Set<string>();
    for (const key of Object.keys(a)) if (a[key] !== b[key]) moved.add(key);
    for (const key of Object.keys(b)) if (a[key] !== b[key]) moved.add(key);
    for (const key of [...moved].sort()) {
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

/** A fingerprint of a fact, event or piece of knowledge and the entities it names as they resolve now. */
export function recordToken(state: WorldState, part: "fact" | "event" | "knowledge", id: string): string {
  const record = part === "fact" ? state.facts[id] : part === "event" ? state.events[id] : state.knowledge[id];
  const ids = !record ? [] : part === "fact" ? [state.facts[id].subjectId, state.facts[id].objectId, state.facts[id].says] : part === "event" ? state.events[id].participants : [state.knowledge[id].whoId, state.knowledge[id].otherId];
  const resolve = part === "fact" ? resolveForFacts : resolveEntity;
  return snapshotToken(record ? { record, parties: ids.map((x) => (x ? resolve(state, x) : null)) } : null);
}

/** The character a fact is really about: an entity followed through merges, then from a persona to its wearer. */
export function resolveForFacts(state: WorldState, id: string): string | null {
  const resolved = resolveEntity(state, id);
  if (!resolved) return null;
  // A persona may since have been merged with a duplicate: the disguise goes with whatever its ID now stands for.
  for (const [persona, wearer] of Object.entries(state.personas)) {
    if (resolveEntity(state, persona) === resolved) return resolveEntity(state, wearer);
  }
  return resolved;
}

/** Disguises stay simple: each persona and wearer resolve to two different active characters, and no wearer is a persona. */
function checkPersonas(state: WorldState) {
  const wearers = new Map<string | null, Set<string | null>>();
  for (const [p, w] of Object.entries(state.personas)) {
    const [rp, rw] = [resolveEntity(state, p), resolveEntity(state, w)];
    if (!rp || !rw) throw new OperationRejected("a disguise names a character who is gone or retired; end the disguise first");
    if (rp === rw) throw new OperationRejected("a merge would make a character wear their own disguise; end the disguise first");
    wearers.set(rp, (wearers.get(rp) ?? new Set()).add(rw));
  }
  for (const ws of wearers.values()) {
    if (ws.size > 1) throw new OperationRejected("that would give one persona two wearers; end one disguise first");
    for (const w of ws) if (wearers.has(w)) throw new OperationRejected("a persona cannot wear, or be, another persona");
  }
}

/**
 * How many pairs of narrated, accepted facts hold two values of a one-value link for the same entity at the same time,
 * as facts see entities (through merges and disguises). `order` places parts in book order.
 */
/**
 * Whether two values of a link nest: places one within the other by narrated part_of facts, so living at a parsonage
 * and living in its village are one stay, not rivals. Never for part_of itself. `extra` adds part_of facts not yet in
 * the world, such as a run's own.
 */
export function nestedValues(state: WorldState, extra: FactSnapshot[] = []): (link: string, a: string, b: string) => boolean {
  const parents = new Map<string, Set<string>>();
  for (const f of [...Object.values(state.facts), ...extra]) {
    if (f.link !== "part_of" || f.says || f.status !== "accepted") continue;
    const [inner, outer] = [resolveForFacts(state, f.subjectId) ?? f.subjectId, resolveForFacts(state, f.objectId) ?? f.objectId];
    parents.set(inner, (parents.get(inner) ?? new Set()).add(outer));
  }
  const within = (a: string, b: string) => {
    const seen = new Set<string>();
    for (const stack = [a]; stack.length; ) {
      for (const p of parents.get(stack.pop()!) ?? []) {
        if (p === b) return true;
        if (!seen.has(p)) stack.push(seen.add(p) && p);
      }
    }
    return false;
  };
  return (link, a, b) => link !== "part_of" && a !== b && (within(a, b) || within(b, a));
}

export function oneValueOverlaps(state: WorldState, order: Map<string, number>): number {
  const at = (a: string | null) => (a === null ? Number.MAX_SAFE_INTEGER : (order.get(a) ?? Number.MAX_SAFE_INTEGER));
  const nested = nestedValues(state);
  const stretches = new Map<string, { link: string; object: string | null; from: number; until: number }[]>();
  for (const f of Object.values(state.facts)) {
    const type = linkType(state, f.link);
    if (f.says || f.status !== "accepted" || type?.holds !== "one") continue;
    const [subject, object] = [resolveForFacts(state, f.subjectId), resolveForFacts(state, f.objectId)];
    for (const [side, other] of type.symmetric ? [[subject, object], [object, subject]] : [[subject, object]]) {
      const key = `${f.link}|${side}`;
      stretches.set(key, [...(stretches.get(key) ?? []), { link: f.link, object: other, from: at(f.at), until: at(f.until) }]);
    }
  }
  let overlaps = 0;
  for (const list of stretches.values()) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const [a, b] = [list[i], list[j]];
        if (a.object !== b.object && !(a.object && b.object && nested(a.link, a.object, b.object)) && a.from < b.until && b.from < a.until) overlaps += 1;
      }
    }
  }
  return overlaps;
}

/**
 * Story order of a world's events, from the order the book tells them (`told`, event IDs): each placed event told after
 * the fact goes straight after the event it follows, or before the book; the rest keep their telling order.
 */
export function storyOrderOf(state: WorldState, told: string[]): string[] {
  const ids = told.filter((id) => state.events[id]);
  // Events added since the projection was written come last, in no particular order.
  for (const id of Object.keys(state.events)) if (!ids.includes(id)) ids.push(id);
  const placed = (id: string) => {
    const e = state.events[id];
    return e.told === "recalled" && (e.placed ?? false) && (e.after === null || !!state.events[e.after]);
  };
  const followers = new Map<string | null, string[]>();
  for (const id of ids) if (placed(id)) followers.set(state.events[id].after, [...(followers.get(state.events[id].after) ?? []), id]);
  const out: string[] = [];
  const seen = new Set<string>();
  const visit = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    out.push(id);
    for (const f of followers.get(id) ?? []) visit(f);
  };
  for (const f of followers.get(null) ?? []) visit(f);
  for (const id of ids) if (!placed(id)) visit(id);
  for (const id of ids) visit(id);
  return out;
}

/** How many dependencies point forward in the story: an event that comes before something it could not happen without. */
export function dependenciesOutOfOrder(state: WorldState, told: string[]): number {
  const index = new Map(storyOrderOf(state, told).map((id, i) => [id, i]));
  return Object.entries(state.dependencies).reduce((n, [e, on]) => n + on.filter((d) => (index.get(d) ?? 0) >= (index.get(e) ?? 0)).length, 0);
}

export function stateHash(state: WorldState): string {
  return createHash("sha256").update(JSON.stringify(canonical(state))).digest("hex");
}
