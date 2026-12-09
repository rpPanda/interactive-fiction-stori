// An instruction becomes proposed changes: one model call, each change turned into an operation and checked by code.
import { randomUUID } from "node:crypto";
import type { Db } from "@/src/db";
import { callStructured } from "@/src/llm/call";
import { describeOperation, inWords, PROFILE_LABEL, VOICE_LABEL } from "@/src/world/describe";
import { applyEditsInTransaction, currentState, newDeviceId, newEntityId, previewEdits, type Effect } from "@/src/world/edits";
import { loadOperations } from "@/src/world/log";
import { AXES, DESCRIPTION_MAX, PROFILE_FIELDS, QUOTE_MAX, Standing, STANDINGS, VOICE_ASPECTS, type OperationBody } from "@/src/world/operations";
import { passageForQuote } from "@/src/builder/extract/common";
import { diffStates, firstChanged, OperationRejected, replay, resolveEntity, type Expected, type WorldState } from "@/src/world/reducer";
import { proposePrompt, type ProposedChange } from "./prompt";

export const STAGE = "edit";
export const INSTRUCTION_MAX = 1000;

/** What a proposal row holds: the operation, the model's reason, and what it looked like when proposed. */
export interface EditProposal {
  body: OperationBody | null;
  change: ProposedChange;
  summary: string;
  /** The text it replaces, for a before-and-after; null when there was none. */
  was: string | null;
  now: string | null;
  effects: Effect[];
  /** What the change would replace, as it was when proposed; acceptance requires it unchanged. */
  expected?: Expected[];
}

export interface EditRunReport {
  status: "done" | "failed";
  notes?: string;
  error?: string;
  proposed?: number;
  costUsd?: number | null;
}

/** Short refs for the model ("e12", "d2"), so it never copies a UUID. */
function refsFor(state: WorldState) {
  const entities = Object.values(state.entities)
    .filter((e) => e.status !== "merged")
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
  const entityRef = new Map(entities.map((e, i) => [`e${i + 1}`, e.id]));
  const deviceRef = new Map(Object.keys(state.devices).map((id, i) => [`d${i + 1}`, id]));
  return { entities, entityRef, deviceRef };
}

/** Short refs for the focus character's moments ("m3"), so remove_moment never copies a UUID. */
function momentRefs(state: WorldState, focus: string | null) {
  const parties = (id: string) => [resolveEntity(state, state.interactions[id].fromId), resolveEntity(state, state.interactions[id].towardId)];
  const ids = focus ? Object.keys(state.interactions).filter((id) => parties(id).includes(focus)).sort() : [];
  return new Map(ids.map((id, i) => [`m${i + 1}`, id]));
}

class Refused extends Error {}

/** One proposed change as an operation, or why it cannot be one. */
async function toBody(
  c: ProposedChange,
  state: WorldState,
  refs: ReturnType<typeof refsFor>,
  moments: Map<string, string>,
  findPassage: (quote: string) => Promise<{ address: string; at: string } | { error: string }>,
): Promise<OperationBody> {
  const entity = () => {
    const id = refs.entityRef.get(c.entity.trim());
    if (!id) throw new Refused(`it names an entity that is not in the world (${c.entity || "none"})`);
    return id;
  };
  const need = (value: string, what: string) => {
    if (!value.trim()) throw new Refused(`it gives no ${what}`);
    return value.trim();
  };
  const oneLine = (value: string) => value.trim().slice(0, DESCRIPTION_MAX);
  switch (c.action) {
    case "rename":
      return { kind: "entity.rename", entityId: entity(), name: need(c.name, "name") };
    case "add_name":
      return { kind: "entity.alias.add", entityId: entity(), alias: need(c.name, "name") };
    case "remove_name":
      return { kind: "entity.alias.remove", entityId: entity(), alias: need(c.name, "name") };
    case "describe":
      return { kind: "entity.describe", entityId: entity(), description: oneLine(need(c.text, "description")) };
    case "merge": {
      const intoId = refs.entityRef.get(c.target.trim());
      if (!intoId) throw new Refused(`it merges into an entity that is not in the world (${c.target || "none"})`);
      return { kind: "entity.merge", fromId: entity(), intoId };
    }
    case "split": {
      const fromId = entity();
      const name = need(c.name, "name");
      return { kind: "entity.split", fromId, newEntityId: newEntityId(state, state.entities[fromId].kind, name), name, aliases: c.names, description: oneLine(c.text) };
    }
    case "retire":
      return { kind: "entity.retire", entityId: entity(), reason: oneLine(need(c.text, "reason")) };
    case "restore":
      return { kind: "entity.restore", entityId: entity() };
    case "add_entity": {
      if (!c.kind) throw new Refused("it gives no kind");
      const name = need(c.name, "name");
      return { kind: "entity.add", entityId: newEntityId(state, c.kind, name), entityKind: c.kind, name, description: oneLine(c.text), aliases: c.names, sourceDivisions: [] };
    }
    case "set_profile": {
      const field = PROFILE_FIELDS.find((f) => f === c.field);
      if (!field) throw new Refused(`"${c.field}" is not a profile field`);
      return { kind: "world.profile.set", field, text: need(c.text, "text"), passages: state.profile[field]?.passages ?? [] };
    }
    case "set_voice": {
      const aspect = VOICE_ASPECTS.find((f) => f === c.field);
      if (!aspect) throw new Refused(`"${c.field}" is not a voice aspect`);
      return { kind: "world.voice.set", aspect, text: need(c.text, "text"), passages: state.voice[aspect]?.passages ?? [] };
    }
    case "set_device": {
      const existing = c.target.trim() ? refs.deviceRef.get(c.target.trim()) : undefined;
      if (c.target.trim() && !existing) throw new Refused(`it names a device that is not in the world (${c.target})`);
      return {
        kind: "world.device.set",
        deviceId: existing ?? newDeviceId(),
        name: need(c.name, "name"),
        text: need(c.text, "text"),
        passages: existing ? state.devices[existing].passages : [],
      };
    }
    case "remove_device": {
      const id = refs.deviceRef.get(c.target.trim());
      if (!id) throw new Refused(`it names a device that is not in the world (${c.target || "none"})`);
      return { kind: "world.device.remove", deviceId: id };
    }
    case "add_moment": {
      const fromId = entity();
      const towardId = refs.entityRef.get(c.target.trim());
      if (!towardId) throw new Refused(`it names a character that is not in the world (${c.target || "none"})`);
      const standings = c.names.map((word) => {
        const axis = AXES.find((a) => (STANDINGS[a] as readonly string[]).includes(word.trim()));
        if (!axis) throw new Refused(`"${word}" is not a standing`);
        return Standing.parse({ axis, word: word.trim() });
      });
      if (!standings.length) throw new Refused("it gives no standing");
      const found = await findPassage(need(c.name, "words from the book"));
      if ("error" in found) throw new Refused(found.error);
      return {
        kind: "relationship.interact",
        interactionId: randomUUID(),
        fromId,
        towardId,
        at: found.at,
        summary: oneLine(need(c.text, "moment")),
        standings,
        passages: [found.address],
        quote: c.name.trim().slice(0, QUOTE_MAX),
        certainty: "stated",
      };
    }
    case "remove_moment": {
      const id = moments.get(c.target.trim());
      if (!id) throw new Refused(`it names a moment that is not recorded (${c.target || "none"})`);
      return { kind: "relationship.remove", interactionId: id };
    }
  }
}

/** The text a change replaces and the text it puts in, for showing as before and after. */
function beforeAndAfter(body: OperationBody, state: WorldState): { was: string | null; now: string | null } {
  switch (body.kind) {
    case "entity.rename":
      return { was: state.entities[body.entityId]?.name ?? null, now: body.name };
    case "entity.describe":
      return { was: state.entities[body.entityId]?.description || null, now: body.description };
    case "world.profile.set":
      return { was: state.profile[body.field]?.text ?? null, now: body.text };
    case "world.voice.set":
      return { was: state.voice[body.aspect]?.text ?? null, now: body.text };
    case "world.device.set":
      return { was: state.devices[body.deviceId]?.text ?? null, now: body.text };
    case "relationship.interact":
      return { was: null, now: `${body.summary} \u201c${body.quote}\u201d` };
    case "relationship.remove":
      return { was: state.interactions[body.interactionId]?.summary ?? null, now: null };
    case "entity.add":
    case "entity.split":
      return { was: null, now: body.description || null };
    case "entity.retire":
      return { was: null, now: body.reason };
    default:
      return { was: null, now: null };
  }
}

export async function createEditRun(db: Db, worldId: string, instruction: string, focusEntityId: string | null): Promise<string> {
  const runId = randomUUID();
  await db
    .insertInto("builder_run")
    .values({
      id: runId,
      world_id: worldId,
      stage: STAGE,
      params: JSON.stringify({ instruction, focusEntityId, promptId: proposePrompt.id, promptVersion: proposePrompt.version }),
    })
    .execute();
  return runId;
}

/** Makes the model call for a run and stores each proposed change as a pending or flagged proposal. Writes the run's report last. */
export async function proposeEdits(
  db: Db,
  worldId: string,
  runId: string,
  instruction: string,
  focusEntityId: string | null,
  line: { label: string; text: string } | null = null,
): Promise<EditRunReport> {
  const finish = async (report: EditRunReport) => {
    await db.updateTable("builder_run").set({ report: JSON.stringify(report) }).where("id", "=", runId).execute();
    return report;
  };
  try {
    const state = await currentState(db, worldId);
    const refs = refsFor(state);
    const refOf = new Map([...refs.entityRef].map(([ref, id]) => [id, ref]));
    const world = await db.selectFrom("world").select("name").where("id", "=", worldId).executeTakeFirstOrThrow();
    const works = await db
      .selectFrom("world_source")
      .innerJoin("work", "work.id", "world_source.work_id")
      .select("work.title")
      .where("world_source.world_id", "=", worldId)
      .orderBy("world_source.in_world_order")
      .execute();
    const devices = [...refs.deviceRef].map(([ref, id]) => `${ref} | ${state.devices[id].name} | ${state.devices[id].text}`);
    const moments = momentRefs(state, focusEntityId);
    const nameOf = (id: string) => state.entities[id]?.name ?? "?";
    const result = await callStructured({ db, stage: STAGE, tier: "strong", runId, unit: "instruction" }, proposePrompt, {
      worldName: world.name,
      books: works.map((w) => w.title).join(", "),
      instruction,
      line,
      focus: focusEntityId ? (refOf.get(focusEntityId) ?? null) : null,
      entities: refs.entities.map(
        (e) => `${refOf.get(e.id)} | ${e.kind} | ${e.name} | ${e.aliases.join(", ") || "-"} | ${e.description || "-"}${e.status === "retired" ? " (retired)" : ""}`,
      ),
      profile: PROFILE_FIELDS.filter((f) => state.profile[f]).map((f) => `${f} (${PROFILE_LABEL[f]}): ${state.profile[f].text}`),
      voice: VOICE_ASPECTS.filter((a) => state.voice[a]).map((a) => `${a} (${VOICE_LABEL[a]}): ${state.voice[a].text}`),
      devices,
      moments: [...moments].map(([ref, id]) => {
        const m = state.interactions[id];
        return `${ref} | ${nameOf(m.fromId)} \u2192 ${nameOf(m.towardId)} | ${m.standings.map((x) => x.word).join(", ")} | ${m.summary}`;
      }),
    });
    if (!result.ok) return finish({ status: "failed", error: result.error });

    const names = Object.fromEntries(Object.values(state.entities).map((e) => [e.id, e.name]));
    const deviceNames = Object.fromEntries(Object.entries(state.devices).map(([k, d]) => [k, d.name]));
    const momentNames = Object.fromEntries(Object.entries(state.interactions).map(([k, m]) => [k, `${nameOf(m.fromId)} \u2192 ${nameOf(m.towardId)}`]));
    const rows: { unit: string; proposal: EditProposal; status: "pending" | "flagged"; reason: string | null }[] = [];
    for (const [index, change] of result.output.changes.entries()) {
      let proposal: EditProposal;
      let status: "pending" | "flagged" = "pending";
      let reason: string | null = null;
      try {
        const body = await toBody(change, state, refs, moments, (quote) => passageForQuote(db, worldId, null, quote));
        const preview = await previewEdits(db, worldId, [body], state);
        if (!preview.ok) {
          status = "flagged";
          reason = inWords(preview.reason, names);
        }
        proposal = {
          body,
          change,
          summary: describeOperation(body, names, deviceNames, momentNames),
          ...beforeAndAfter(body, state),
          effects: preview.ok ? preview.effects : [],
          expected: preview.ok ? diffStates(state, preview.after).map(({ part, key, before }) => ({ part, key, before }) as Expected) : [],
        };
      } catch (e) {
        if (!(e instanceof Refused)) throw e;
        status = "flagged";
        reason = inWords(e.message, names);
        proposal = { body: null, change, summary: `${change.action.replace("_", " ")} ${change.name || change.entity}`.trim(), was: null, now: null, effects: [] };
      }
      rows.push({ unit: `change:${index}`, proposal, status, reason });
    }
    // The proposals and the report appear together, so a half-written set is never on offer.
    const report: EditRunReport = { status: "done", notes: result.output.notes, proposed: rows.length, costUsd: result.costUsd };
    await db.transaction().execute(async (trx) => {
      if (rows.length) {
        await trx
          .insertInto("proposal")
          .values(
            rows.map((r) => ({
              id: randomUUID(),
              run_id: runId,
              world_id: worldId,
              stage: STAGE,
              unit: r.unit,
              model_call_id: result.callId,
              payload: JSON.stringify(r.proposal),
              status: r.status,
              reason: r.reason,
            })),
          )
          .execute();
      }
      await trx.updateTable("builder_run").set({ report: JSON.stringify(report) }).where("id", "=", runId).execute();
    });
    return report;
  } catch (e) {
    return finish({ status: "failed", error: e instanceof Error ? e.message : String(e) });
  }
}

/**
 * Applies a pending proposal as the builder's edit, in one transaction with its decision: checked again against
 * the world as it is now, and refused if what it would replace has changed since it was proposed.
 */
export async function acceptProposal(db: Db, worldId: string, proposalId: string): Promise<{ ok: true; seq: number; summary: string } | { ok: false; error: string }> {
  return db.transaction().execute(async (trx) => {
    // The world first, then the proposal: the order every review decision and undo takes, so none waits on another.
    await trx.selectFrom("world").select("id").where("id", "=", worldId).forUpdate().executeTakeFirstOrThrow();
    const row = await trx
      .selectFrom("proposal")
      .select(["payload", "status"])
      .where("id", "=", proposalId)
      .where("world_id", "=", worldId)
      .where("stage", "=", STAGE)
      .forUpdate()
      .executeTakeFirst();
    if (!row) return { ok: false, error: "No such proposal." };
    if (row.status !== "pending") return { ok: false, error: `This change is already ${row.status}.` };
    const proposal = row.payload as unknown as EditProposal;
    if (!proposal.body) return { ok: false, error: "This change cannot be applied." };
    const flag = async (reason: string) => {
      await trx.updateTable("proposal").set({ status: "flagged", reason }).where("id", "=", proposalId).execute();
      return { ok: false as const, error: reason };
    };

    const state = replay(await loadOperations(trx, worldId));
    const names = Object.fromEntries(Object.values(state.entities).map((e) => [e.id, e.name]));
    const changed = firstChanged(state, proposal.expected ?? []);
    if (changed) return flag(inWords(`No longer applies: ${changed} changed after this was proposed; ask again`, names));
    let result;
    try {
      result = await applyEditsInTransaction(trx, worldId, [proposal.body], "builder:instruction", proposalId);
    } catch (e) {
      if (e instanceof OperationRejected) return flag(inWords(`No longer applies: ${e.message}`, names));
      throw e;
    }
    if (result.rejected.length) return flag(inWords(`No longer applies: ${result.rejected[0].reason}`, names));
    await trx.updateTable("proposal").set({ status: "accepted", reason: null }).where("id", "=", proposalId).execute();
    return { ok: true, seq: result.applied[0].seq, summary: proposal.summary };
  });
}

/** Rejects a pending proposal. False when it was already decided. */
export async function rejectProposal(db: Db, worldId: string, proposalId: string): Promise<boolean> {
  const result = await db
    .updateTable("proposal")
    .set({ status: "rejected", reason: "Rejected by the builder" })
    .where("id", "=", proposalId)
    .where("world_id", "=", worldId)
    .where("stage", "=", STAGE)
    .where("status", "=", "pending")
    .executeTakeFirst();
  return Number(result.numUpdatedRows) > 0;
}
