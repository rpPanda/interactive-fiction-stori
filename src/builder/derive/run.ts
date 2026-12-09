// Derive (W3): sheets for the entities that matter most, then the story material of the whole world: entry seats,
// tensions, what major events depend on, and invariants for the author to confirm. Everything lands as operations,
// editable and undoable like the rest.
import { randomUUID } from "node:crypto";
import type { Db } from "@/src/db";
import { callOrReuse, pool } from "@/src/builder/extract/common";
import { linkLabel, PROFILE_LABEL } from "@/src/world/describe";
import { currentState } from "@/src/world/edits";
import { appendInTransaction, loadOperations } from "@/src/world/log";
import { PASSAGES_MAX, PROFILE_FIELDS, SHEET_FIELDS, TEXT_MAX, type OperationBody } from "@/src/world/operations";
import { projectInTransaction } from "@/src/world/projection";
import { storyOrder } from "@/src/viewer/facts";
import { replay, resolveEntity, resolveForFacts, snapshotToken, type WorldState } from "@/src/world/reducer";
import { loadColumns } from "@/src/viewer/map";
import { materialPrompt, sheetPrompt } from "./prompt";

export const STAGE = "derive";
const PASSAGES_PER_SHEET = 30;

export interface DeriveOptions {
  worldId: string;
  characters?: number;
  places?: number;
  /** Write sheets again for entities that have one. */
  force?: boolean;
  reuseRunIds?: string[];
  concurrency?: number;
  log?: (message: string) => void;
}

/** What the world records about one entity, in lines a model can read. */
export function recordOf(state: WorldState, id: string, order: (i: WorldState["interactions"][string]) => number = () => 0): string[] {
  const e = state.entities[id];
  const name = (x: string | null) => (x ? (state.entities[resolveEntity(state, x) ?? x]?.name ?? "someone") : "");
  const is = (x: string) => resolveEntity(state, x) === id;
  // Facts about a persona belong to its wearer; a persona's own sheet still shows them.
  const isFact = (x: string) => is(x) || resolveForFacts(state, x) === id;
  const facts = Object.values(state.facts)
    .filter((f) => isFact(f.subjectId) || isFact(f.objectId))
    .map((f) => `${f.says ? `${name(f.says)} says: ` : "Fact: "}${name(f.subjectId)} ${linkLabel(f.link, state.links)} ${name(f.objectId)}${f.until ? " (no longer)" : ""}`);
  // Every moment, in book order, so a sheet's standings can be judged from the whole arc rather than the last word.
  const partOf = (at: string) => at.split("/")[1] ?? at;
  const arcs = new Map<string, string[]>();
  for (const i of [...Object.values(state.interactions)].sort((a, b) => order(a) - order(b))) {
    if (!is(i.fromId) && !is(i.towardId)) continue;
    const pair = `${name(i.fromId)} → ${name(i.towardId)}`;
    arcs.set(pair, [...(arcs.get(pair) ?? []), `part ${partOf(i.at)}: ${i.standings.map((s) => s.word).join(", ")}`]);
  }
  const knowledge = Object.values(state.knowledge)
    .filter((k) => is(k.whoId) || (k.otherId && is(k.otherId)))
    .map((k) => `${name(k.whoId)} ${k.act}${k.otherId ? ` ${k.act === "reveals" ? "to" : "from"} ${name(k.otherId)}` : ""}: ${k.what}`);
  return [
    `Name: ${e.name}`,
    `Other names: ${e.aliases.join(", ") || "none"}`,
    `Description: ${e.description || "none"}`,
    ...facts.slice(0, 40),
    ...[...arcs].sort((a, b) => b[1].length - a[1].length).slice(0, 20).map(([pair, steps]) => `Moments ${pair}: ${steps.join("; ")}`),
    ...knowledge.slice(0, 25),
  ];
}

/** Evenly spread items: the first, the last, and the rest at equal steps. */
export const spread = <T>(items: T[], n: number): T[] =>
  items.length <= n ? items : Array.from({ length: n }, (_, i) => items[Math.round((i * (items.length - 1)) / (n - 1))]);

export async function derive(db: Db, options: DeriveOptions) {
  const log = options.log ?? (() => {});
  const started = performance.now();
  const { worldId } = options;
  const state = await currentState(db, worldId);
  const reuse = options.reuseRunIds ?? [];
  const runId = randomUUID();
  await db
    .insertInto("builder_run")
    .values({ id: runId, world_id: worldId, stage: STAGE, params: JSON.stringify({ characters: options.characters ?? 16, places: options.places ?? 8, prompts: [sheetPrompt.id, sheetPrompt.version, materialPrompt.id, materialPrompt.version] }) })
    .execute();
  const works = await db
    .selectFrom("world_source")
    .innerJoin("work", "work.id", "world_source.work_id")
    .select("work.title")
    .where("world_source.world_id", "=", worldId)
    .orderBy("world_source.in_world_order")
    .execute();
  const workTitles = works.map((w) => w.title).join(", ");
  const ranked = await db.selectFrom("entity").select(["id", "kind", "mention_count"]).where("world_id", "=", worldId).where("status", "=", "active").orderBy("mention_count", "desc").execute();
  const top = (kind: string, n: number) => ranked.filter((e) => e.kind === kind).slice(0, n).map((e) => e.id);
  const partOrder = new Map((await loadColumns(db, worldId)).columns.map((c, i) => [c.address, i]));
  // A sheet is written while a required field is missing: summary, age and status for a character; summary otherwise.
  const required = (id: string) => (state.entities[id].kind === "character" ? ["summary", "age", "status"] : ["summary"]);
  const ops0 = await loadOperations(db, worldId);
  const curated = new Set(ops0.filter((o) => o.layer === "curator" && o.body.kind === "sheet.set").map((o) => (o.body.kind === "sheet.set" ? `${o.body.entityId}:${o.body.field}` : "")));
  const targets = [...top("character", options.characters ?? 16), ...top("place", options.places ?? 8)].filter(
    (id) => options.force || required(id).some((f) => !state.sheets[id]?.[f]),
  );
  log(`run ${runId}: ${targets.length} sheets`);

  let cost = 0;
  const failures: string[] = [];
  const uncited: string[] = [];
  const missing: string[] = [];
  const sheetOps = await pool(targets, options.concurrency ?? 6, async (id): Promise<OperationBody[]> => {
    const entity = state.entities[id];
    const blocks = await db
      .selectFrom("entity_mention")
      .innerJoin("block", "block.id", "entity_mention.block_id")
      .select(["block.address", "block.text"])
      .where("entity_mention.world_id", "=", worldId)
      .where("entity_mention.entity_id", "=", id)
      .orderBy("block.work_id")
      .orderBy("block.position")
      .execute();
    const chosen = spread(blocks.filter((b) => b.address), PASSAGES_PER_SHEET);
    const fields = [...SHEET_FIELDS[entity.kind as keyof typeof SHEET_FIELDS]];
    const result = await callOrReuse(
      { db, stage: STAGE, tier: "strong", runId, unit: `sheet:${id}` },
      sheetPrompt,
      { workTitles, kind: entity.kind, fields, record: recordOf(state, id, (i) => partOrder.get(i.at) ?? 0), paragraphs: chosen.map((b) => b.text) },
      reuse,
    );
    if (!result.ok) {
      failures.push(`${entity.name}: ${result.error}`);
      return [];
    }
    cost += result.costUsd ?? 0;
    log(`  ${entity.name}: ${result.output.fields.length} fields`);
    const seen = new Set<string>();
    const written = result.output.fields
      // A field a person has edited is theirs: a rerun never writes over it.
      .filter((f) => (fields as string[]).includes(f.field) && f.text.trim() && !seen.has(f.field) && seen.add(f.field) && !curated.has(`${id}:${f.field}`))
      .map((f) => ({
        kind: "sheet.set" as const,
        entityId: id,
        field: f.field,
        text: f.text.trim().slice(0, TEXT_MAX),
        passages: [...new Set(f.paragraphs.filter((n) => n >= 1 && n <= chosen.length).map((n) => chosen[n - 1].address!))].slice(0, PASSAGES_MAX),
      }));
    for (const f of written) if (!f.passages.length && f.field !== "age" && f.field !== "standings") uncited.push(`${entity.name}: ${f.field}`);
    for (const f of required(id)) if (!written.some((w) => w.field === f) && !state.sheets[id]?.[f]) missing.push(`${entity.name}: ${f}`);
    return written;
  });

  // Story material reads the whole world: its profile and rules, the major cast with their sheets, and every event.
  // Events in story order (W2's placements), so "earlier" means earlier in the story.
  const told = await db.selectFrom("world_event").select(["id", "book_order"]).where("world_id", "=", worldId).orderBy("book_order").execute();
  const story = storyOrder(
    told
      .filter((r) => state.events[r.id])
      .map((r) => ({ id: r.id, column: 0, summary: "", participants: [], place: null, told: state.events[r.id].told, after: state.events[r.id].after, placed: state.events[r.id].placed ?? false, passages: [], quote: "" })),
  ).map((e) => e.id);
  const storyIndex = new Map(story.map((id, i) => [id, i]));
  const events = story.map((id) => [id, state.events[id]] as const);
  const parts = new Map(
    (await db.selectFrom("division").select(["address", "label"]).where("address", "in", events.length ? [...new Set(events.map(([, e]) => e.at))] : [""]).execute()).map((d) => [d.address, d.label]),
  );
  const eventRef = new Map(events.map(([id], i) => [`v${i + 1}`, id]));
  const castIds = [...top("character", 30), ...top("place", 10), ...top("faction", 6)];
  const castRef = new Map(castIds.map((id, i) => [`c${i + 1}`, id]));
  type SheetOp = Extract<OperationBody, { kind: "sheet.set" }>;
  const drafted = (id: string) => sheetOps.flat().find((o): o is SheetOp => o.kind === "sheet.set" && o.entityId === id && o.field === "summary");
  const sheetSummary = (id: string) => state.sheets[id]?.summary?.text ?? drafted(id)?.text ?? state.entities[id].description;
  const name = (id: string) => state.entities[resolveEntity(state, id) ?? id]?.name ?? "someone";
  // Each kind of material is derived once: a run fills only the kinds the world has none of, so it never duplicates and a
  // kind that failed or came back empty is tried again next time. Edit the rest on the Material page.
  const has = (st: WorldState) => ({
    seats: Object.keys(st.seats).length > 0,
    tensions: Object.keys(st.tensions).length > 0,
    dependencies: Object.keys(st.dependencies).length > 0,
    invariants: Object.keys(st.invariants).length > 0,
  });
  const had = has(state);
  const derivedAlready = had.seats && had.tensions && had.dependencies && had.invariants;
  const material = derivedAlready
    ? ({ ok: false, error: "already derived", callId: "", attemptIds: [] } as const)
    : await callOrReuse(
    { db, stage: STAGE, tier: "strong", runId, unit: "material" },
    materialPrompt,
    {
      workTitles,
      world: [
        ...PROFILE_FIELDS.filter((f) => state.profile[f]).map((f) => `${PROFILE_LABEL[f]}: ${state.profile[f].text}`),
        ...Object.values(state.rules).map((r) => `Rule (${r.binding}): ${r.text}`),
      ],
      cast: [...castRef].map(([ref, id]) => `${ref} | ${state.entities[id].kind} | ${state.entities[id].name} | ${sheetSummary(id).slice(0, 300)}`),
      events: [...eventRef].map(([ref, id]) => {
        const e = state.events[id];
        return `${ref} | ${parts.get(e.at) ?? e.at} | ${e.summary}${e.told === "recalled" ? " (told later)" : ""} | ${e.participants.map(name).join(", ")}`;
      }),
    },
    reuse,
  );
  const materialOps: OperationBody[] = [];
  const droppedDependencies: string[] = [];
  if (!material.ok) {
    if (!derivedAlready) failures.push(`material: ${material.error}`);
  } else {
    cost += material.costUsd ?? 0;
    const ev = (ref: string) => {
      const id = eventRef.get(ref.trim());
      return id ? { id, ...state.events[id] } : null;
    };
    const ents = (refs: string[]) => [...new Set(refs.map((r) => castRef.get(r.trim())).filter((x): x is string => !!x))];
    for (const s of material.output.seats) {
      const e = ev(s.event);
      if (!e || !s.role.trim() || !s.text.trim()) continue;
      const meets = ents(s.meets).filter((id) => state.entities[id].kind === "character");
      materialOps.push({ kind: "seat.set", seatId: randomUUID(), role: s.role.trim().slice(0, 120), at: e.at, text: s.text.trim().slice(0, TEXT_MAX), meets, passages: e.passages.slice(0, PASSAGES_MAX) });
    }
    for (const t of material.output.tensions) {
      const e = ev(t.event);
      const parties = ents(t.parties);
      if (!e || !parties.length || !t.stake.trim() || !t.trigger.trim()) continue;
      materialOps.push({ kind: "tension.set", tensionId: randomUUID(), nature: t.nature, parties, stake: t.stake.trim().slice(0, TEXT_MAX), trigger: t.trigger.trim().slice(0, TEXT_MAX), from: e.at, passages: e.passages.slice(0, PASSAGES_MAX) });
    }
    for (const d of material.output.dependencies) {
      const e = ev(d.event);
      const on = [...new Set(d.on.map((r) => eventRef.get(r.trim())).filter((x): x is string => !!x && x !== e?.id))].filter((x) => {
        // An event can only depend on one that comes before it in the story.
        const ok = e && (storyIndex.get(x) ?? Infinity) < (storyIndex.get(e.id) ?? -1);
        if (!ok) droppedDependencies.push(`${d.event} on ${x}`);
        return ok;
      });
      if (e && on.length) materialOps.push({ kind: "event.depend", eventId: e.id, on });
    }
    for (const text of material.output.invariants) {
      if (text.trim()) materialOps.push({ kind: "world.invariant.set", invariantId: randomUUID(), text: text.trim().slice(0, TEXT_MAX), confirmed: false, passages: [] });
    }
  }
  // Written under the world lock, against the world as it is then: a field a person edited meanwhile is left alone, and
  // material that appeared meanwhile is not doubled.
  const appended = await db.transaction().execute(async (trx) => {
    await trx.selectFrom("world").select("id").where("id", "=", worldId).forUpdate().executeTakeFirstOrThrow();
    const now = replay(await loadOperations(trx, worldId));
    const unchanged = (o: OperationBody) => o.kind !== "sheet.set" || snapshotToken(now.sheets[o.entityId]?.[o.field] ?? null) === snapshotToken(state.sheets[o.entityId]?.[o.field] ?? null);
    const present = has(now);
    // Dependencies are checked again against the story order as it is now: a placement made meanwhile counts.
    const rows = await trx.selectFrom("world_event").select(["id"]).where("world_id", "=", worldId).orderBy("book_order").execute();
    const nowOrder = new Map(
      storyOrder(rows.filter((r) => now.events[r.id]).map((r) => ({ id: r.id, column: 0, summary: "", participants: [], place: null, told: now.events[r.id].told, after: now.events[r.id].after, placed: now.events[r.id].placed ?? false, passages: [], quote: "" }))).map((e, i) => [e.id, i]),
    );
    const fits = (o: OperationBody) => {
      if (o.kind === "seat.set") return !present.seats;
      if (o.kind === "tension.set") return !present.tensions;
      if (o.kind === "world.invariant.set") return !present.invariants;
      if (o.kind !== "event.depend") return true;
      if (present.dependencies || !now.events[o.eventId]) return false;
      o.on = o.on.filter((d) => now.events[d] && (nowOrder.get(d) ?? Infinity) < (nowOrder.get(o.eventId) ?? -1));
      return o.on.length > 0;
    };
    const bodies = [...sheetOps.flat().filter(unchanged), ...materialOps.filter(fits)];
    const result = await appendInTransaction(trx, worldId, bodies.map((body) => ({ body, layer: "extracted" as const, actor: STAGE })));
    return { ...result, hash: (await projectInTransaction(trx, worldId)).hash, bodies };
  });
  const ops = appended.bodies.map((body) => ({ body }));
  const count = (kind: string) => appended.applied.filter((o) => o.body.kind === kind).length;
  const report = {
    sheets: targets.length,
    fields: count("sheet.set"),
    seats: count("seat.set"),
    tensions: count("tension.set"),
    dependencies: count("event.depend"),
    invariants: count("world.invariant.set"),
    materialSkipped: derivedAlready,
    missingRequired: missing,
    uncitedFields: uncited,
    droppedDependencies,
    failures,
    rejected: appended.rejected.map((r) => ({ kind: ops[r.index].body.kind, reason: r.reason })),
    costUsd: Number(cost.toFixed(4)),
    wallSeconds: Math.round((performance.now() - started) / 1000),
    stateHash: appended.hash,
  };
  await db.updateTable("builder_run").set({ report: JSON.stringify(report) }).where("id", "=", runId).execute();
  return { runId, ...report };
}
