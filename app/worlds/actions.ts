"use server";
// The builder's edits. Every action is a public POST endpoint: each checks the editing switch and validates its input.

import { randomUUID } from "node:crypto";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { isKit } from "@/lib/kit";
import { briefFromForm, briefIsEmpty } from "@/lib/vibe";
import { acceptProposal, createEditRun, INSTRUCTION_MAX, proposeEdits, rejectProposal } from "@/src/builder/edit/run";
import { passageForQuote } from "@/src/builder/extract/common";
import { answerQuestion, keepStrengthDoubts, undoAnswers, type Undo } from "@/src/builder/extract/answer";
import { acceptFlagged, rejectFlagged, reopenRejected, settleRivals, syncReviewed } from "@/src/builder/extract/review";
import { describeOperation, inWords } from "@/src/world/describe";
import {
  applyEdits,
  applyEditsInTransaction,
  assertEditing,
  currentState,
  editingEnabled,
  EditingOff,
  newDeviceId,
  newEntityId,
  previewEdits,
  undoBody,
  type Effect,
} from "@/src/world/edits";
import { AXES, DESCRIPTION_MAX, ENTITY_KINDS, NAME_MAX, name as worldName, OperationBody, PASSAGES_MAX, PROFILE_FIELDS, QUOTE_MAX, Standing, TENSION_KINDS, VOICE_ASPECTS } from "@/src/world/operations";
import { interactionToken, OperationRejected, recordToken, replay, resolveEntity, snapshotToken, type WorldState } from "@/src/world/reducer";
import { changesReviewedMaterial } from "@/src/world/material";
import { MATERIAL_INTENTS, materialBody, materialRecord } from "./material-edits";
import { loadOperations } from "@/src/world/log";
import { SAMPLE_KINDS, sampleRecord, type SampleKind } from "@/src/viewer/quality";
import { looksFor } from "@/src/viewer/look";
import { loadColumns } from "@/src/viewer/map";
import { eventCorrection } from "@/src/viewer/story";
import { notQuiteInstruction, savedLine, sheetLines } from "@/src/viewer/people";
import { viewerDb } from "@/src/viewer/queries";
import { authorizeWorld, NEEDS_KEY } from "@/src/auth/access";
import { authorizeKitWorld, changesLookOrBrief } from "@/src/looks/access";
import type { Db } from "@/src/db";
import type { Reader } from "@/src/identity/reader";
import { whoBuilds } from "@/src/keys/reader";
import { payerFor, type Payer } from "@/src/keys/run";

export type EditResult =
  | { ok: true; message: string; undoSeq: number | null; href?: string }
  | { ok: "preview"; message: string; effects: Effect[]; op: string; seq: number }
  | { ok: false; error: string }
  | null;

const id = z.uuid();
const field = (name: string) => z.string({ error: `${name} is missing.` }).trim().min(1, `${name} is empty.`);
const list = (form: FormData, key: string) => form.getAll(key).map(String).filter(Boolean);

/** Resolves a typed name to the one active entity of that kind. */
function byName(state: WorldState, kind: string, name: string): string {
  const matches = Object.values(state.entities).filter((e) => e.status === "active" && e.kind === kind && e.name === name.trim());
  if (!matches.length) throw new OperationRejected(`No ${kind} called ${name}.`);
  if (matches.length > 1) throw new OperationRejected(`${matches.length} ${kind}s are called ${name}; rename one first.`);
  return matches[0].id;
}

/** Turns one submitted form into the operation it asks for. */
function bodyFor(intent: string, form: FormData, state: WorldState): OperationBody {
  const get = (key: string) => form.get(key);
  const entityId = () => id.parse(get("entityId"));
  const passages = () => list(form, "passages");
  switch (intent) {
    case "rename":
      return { kind: "entity.rename", entityId: entityId(), name: field("Name").parse(get("name")).trim() };
    case "describe":
      return { kind: "entity.describe", entityId: entityId(), description: field("Description").parse(get("description")).trim() };
    case "alias.add":
      return { kind: "entity.alias.add", entityId: entityId(), alias: field("Name").parse(get("alias")).trim() };
    case "alias.remove":
      return { kind: "entity.alias.remove", entityId: entityId(), alias: field("Name").parse(get("alias")) };
    case "merge": {
      const from = state.entities[entityId()];
      if (!from) throw new OperationRejected("Unknown entity.");
      // A page that knows which entry to join names it by its ID: same-named entries cannot be told apart by name.
      return { kind: "entity.merge", fromId: from.id, intoId: get("intoId") ? id.parse(get("intoId")) : byName(state, from.kind, field("Into").parse(get("into"))) };
    }
    case "check":
      return { kind: "entity.check", entityId: entityId() };
    case "split": {
      const from = state.entities[entityId()];
      if (!from) throw new OperationRejected("Unknown entity.");
      const name = field("Name").parse(get("name")).trim();
      return {
        kind: "entity.split",
        fromId: from.id,
        newEntityId: newEntityId(state, from.kind, name),
        name,
        aliases: list(form, "aliases"),
        description: String(get("description") ?? "").trim(),
      };
    }
    case "retire":
      return { kind: "entity.retire", entityId: entityId(), reason: field("Reason").parse(get("reason")).trim() };
    case "restore":
      return { kind: "entity.restore", entityId: entityId() };
    case "add": {
      const kind = z.enum(ENTITY_KINDS).parse(get("kind"));
      const name = field("Name").parse(get("name")).trim();
      return {
        kind: "entity.add",
        entityId: newEntityId(state, kind, name),
        entityKind: kind,
        name,
        description: String(get("description") ?? "").trim(),
        aliases: String(get("aliases") ?? "")
          .split(",")
          .map((a) => a.trim())
          .filter(Boolean),
        sourceDivisions: [],
      };
    }
    case "profile.set":
      return { kind: "world.profile.set", field: z.enum(PROFILE_FIELDS).parse(get("field")), text: field("Text").parse(get("text")).trim(), passages: passages() };
    case "voice.set":
      return { kind: "world.voice.set", aspect: z.enum(VOICE_ASPECTS).parse(get("aspect")), text: field("Text").parse(get("text")).trim(), passages: passages() };
    case "device.set":
      return {
        kind: "world.device.set",
        deviceId: get("deviceId") ? id.parse(get("deviceId")) : newDeviceId(),
        name: field("Name").parse(get("name")).trim(),
        text: field("Text").parse(get("text")).trim(),
        passages: passages(),
      };
    case "device.remove":
      return { kind: "world.device.remove", deviceId: id.parse(get("deviceId")) };
    case "rule.set":
      return {
        kind: "world.rule.set",
        ruleId: get("ruleId") ? id.parse(get("ruleId")) : randomUUID(),
        text: field("Rule").parse(get("text")).trim(),
        binding: z.enum(["hard", "lore"]).parse(get("binding")),
        passages: passages(),
      };
    case "persona": {
      const persona = state.entities[entityId()];
      if (!persona) throw new OperationRejected("Unknown entity.");
      const wearer = String(get("wearer") ?? "").trim();
      return { kind: "entity.persona", personaId: persona.id, wearerId: wearer ? byName(state, "character", wearer) : null };
    }
    case "rule.remove":
      return { kind: "world.rule.remove", ruleId: id.parse(get("ruleId")) };
    case "brief.set": {
      // The author's words about the feel they want: kept in the log, read by the kit drafter, never by the page.
      const brief = briefFromForm(get, state.brief?.brief?.references ?? []);
      return { kind: "kit.brief.set", brief: briefIsEmpty(brief) ? null : brief };
    }
    default:
      throw new OperationRejected(`Unknown edit: ${intent}`);
  }
}

/** An interaction from its form: who toward whom, the standings chosen, and a passage found from typed words. */
async function relationshipBody(intent: string, form: FormData, state: WorldState, db: ReturnType<typeof viewerDb>, worldId: string): Promise<OperationBody> {
  const get = (key: string) => form.get(key);
  if (intent === "relationship.remove") return { kind: "relationship.remove", interactionId: id.parse(get("interactionId")) };
  const was = intent === "relationship.revise" ? state.interactions[id.parse(get("interactionId"))] : undefined;
  if (intent === "relationship.revise" && !was) throw new OperationRejected("No such interaction.");
  let [fromId, towardId] = z.tuple([id, id]).parse(String(get("direction") ?? "").split(":"));
  // A revision keeps the IDs the moment was recorded with (reversed if the direction flips), so undoing a merge since
  // still takes the moment back to the character it was about.
  if (was) {
    const same = resolveEntity(state, was.fromId) === fromId && resolveEntity(state, was.towardId) === towardId;
    const flipped = resolveEntity(state, was.fromId) === towardId && resolveEntity(state, was.towardId) === fromId;
    if (same) [fromId, towardId] = [was.fromId, was.towardId];
    else if (flipped) [fromId, towardId] = [was.towardId, was.fromId];
  }
  const standings = AXES.flatMap((axis) => {
    const word = String(get(axis) ?? "");
    return word ? [Standing.parse({ axis, word })] : [];
  });
  if (!standings.length) throw new OperationRejected("Choose at least one standing.");
  const at = was?.at ?? z.string().min(1, "Choose a part of the book.").parse(get("at"));
  const quote = String(get("quote") ?? "").trim().slice(0, QUOTE_MAX);
  let passages = was?.passages ?? [];
  if (quote) {
    const found = await passageForQuote(db, worldId, at, quote);
    if ("error" in found) throw new OperationRejected(`${found.error.charAt(0).toUpperCase()}${found.error.slice(1)}.`);
    passages = [found.address];
  }
  const body = {
    fromId,
    towardId,
    at,
    summary: field("Summary").parse(get("summary")).trim().slice(0, DESCRIPTION_MAX),
    standings,
    passages,
    quote: quote || (was?.quote ?? ""),
    certainty: z.enum(["stated", "implied"]).parse(get("certainty")),
  };
  return was
    ? { kind: "relationship.revise", interactionId: id.parse(get("interactionId")), ...body }
    : { kind: "relationship.interact", interactionId: randomUUID(), ...body };
}

/** Edits to facts, events and knowledge, each made against the record a form showed. */
const RECORD_EDITS: Record<string, { part: "fact" | "event" | "knowledge"; key: string }> = {
  "fact.dispute": { part: "fact", key: "factId" },
  "fact.confirm": { part: "fact", key: "factId" },
  "fact.end": { part: "fact", key: "factId" },
  "fact.remove": { part: "fact", key: "factId" },
  "event.remove": { part: "event", key: "eventId" },
  "event.after": { part: "event", key: "eventId" },
  "event.edit": { part: "event", key: "eventId" },
  "event.undepend": { part: "event", key: "eventId" },
  "knowledge.remove": { part: "knowledge", key: "knowledgeId" },
};

function recordBody(intent: string, recordId: string, form: FormData, state: WorldState): OperationBody {
  switch (intent) {
    case "event.remove":
      return { kind: "event.remove", eventId: recordId };
    case "knowledge.remove":
      return { kind: "knowledge.remove", knowledgeId: recordId };
    case "fact.remove":
      return { kind: "fact.remove", factId: recordId };
  }
  if (intent === "event.undepend") return { kind: "event.depend", eventId: recordId, on: [] };
  if (intent === "event.edit") {
    // The story page: what an event says and, if the book tells it after the fact, when it happens.
    const summary = field("What happens").parse(form.get("summary")).slice(0, DESCRIPTION_MAX);
    return eventCorrection(state, recordId, summary, form.has("when") ? String(form.get("when")) : null);
  }
  if (intent === "event.after") {
    // Where an event told after the fact belongs in the story: after another event, or before the book begins.
    const event = state.events[recordId];
    if (!event) throw new OperationRejected("No such event.");
    const after = String(form.get("after") ?? "");
    return { kind: "event.revise", eventId: recordId, ...event, after: after ? id.parse(after) : null, placed: true };
  }
  const fact = state.facts[recordId];
  if (!fact) throw new OperationRejected("No such fact.");
  if (intent === "fact.confirm") {
    // A person takes a character's claim as true: it becomes a fact, kept with who said it in its note.
    if (!fact.says) throw new OperationRejected("This is already a fact, not a claim.");
    const speaker = state.entities[fact.says]?.name ?? "a character";
    return { kind: "fact.revise", factId: recordId, ...fact, says: null, note: `Taken as true by the builder; ${speaker} said it.`.slice(0, DESCRIPTION_MAX) };
  }
  if (intent === "fact.dispute") {
    const disputed = fact.status !== "disputed";
    const note = String(form.get("note") ?? "").trim().slice(0, DESCRIPTION_MAX);
    if (disputed && !note) throw new OperationRejected("Say why it is disputed.");
    return { kind: "fact.revise", factId: recordId, ...fact, status: disputed ? "disputed" : "accepted", note: disputed ? note : "" };
  }
  // fact.end: the part where it stops holding, or none while it still holds. The guard checks it is not before the start.
  const until = String(form.get("until") ?? "");
  return { kind: "fact.revise", factId: recordId, ...fact, until: until || null };
}

const DERIVED_EDITS = new Set(["sheet.set", "seat.set", "seat.remove", "tension.set", "tension.remove", "invariant.set", "invariant.confirm", "invariant.remove", ...MATERIAL_INTENTS]);

/** A derived record's edit, and the record as it is now, whose fingerprint the form must carry. */
function derivedBody(intent: string, form: FormData, state: WorldState, cited: string | null): { body: OperationBody; record: unknown } {
  if (MATERIAL_INTENTS.has(intent)) return { body: materialBody(intent, form, state), record: materialRecord(intent, form, state) };
  const get = (key: string) => form.get(key);
  const text = (key: string, what: string) => field(what).parse(get(key)).trim();
  switch (intent) {
    case "sheet.set": {
      const entityId = id.parse(get("entityId"));
      const sheetField = z.string().min(1).parse(get("field"));
      const was = state.sheets[entityId]?.[sheetField];
      return { body: { kind: "sheet.set", entityId, field: sheetField, text: String(get("text") ?? "").trim(), passages: was?.passages ?? [] }, record: was };
    }
    case "seat.set": {
      const seatId = id.parse(get("seatId"));
      const was = state.seats[seatId];
      if (!was) throw new OperationRejected("No such entry seat.");
      return { body: { kind: "seat.set", seatId, ...was, role: text("role", "Role"), text: text("text", "Text") }, record: was };
    }
    case "seat.remove": {
      const seatId = id.parse(get("seatId"));
      return { body: { kind: "seat.remove", seatId }, record: state.seats[seatId] };
    }
    case "tension.set": {
      const tensionId = id.parse(get("tensionId"));
      const was = state.tensions[tensionId];
      if (!was) throw new OperationRejected("No such tension.");
      return {
        body: { kind: "tension.set", tensionId, ...was, nature: z.enum(TENSION_KINDS).parse(get("nature")), stake: text("stake", "Stake"), trigger: text("trigger", "Trigger") },
        record: was,
      };
    }
    case "tension.remove": {
      const tensionId = id.parse(get("tensionId"));
      return { body: { kind: "tension.remove", tensionId }, record: state.tensions[tensionId] };
    }
    case "invariant.set": {
      const invariantId = get("invariantId") ? id.parse(get("invariantId")) : randomUUID();
      const was = state.invariants[invariantId];
      // Written by a person it counts as theirs, once it cites the book.
      const passages = [...new Set([...(cited ? [cited] : []), ...(was?.passages ?? [])])].slice(0, PASSAGES_MAX);
      return { body: { kind: "world.invariant.set", invariantId, text: text("text", "Invariant"), confirmed: passages.length > 0, passages }, record: was };
    }
    case "invariant.confirm": {
      const invariantId = id.parse(get("invariantId"));
      const was = state.invariants[invariantId];
      if (!was) throw new OperationRejected("No such invariant.");
      const passages = [...new Set([...(cited ? [cited] : []), ...was.passages])].slice(0, PASSAGES_MAX);
      return { body: { kind: "world.invariant.set", invariantId, ...was, confirmed: !was.confirmed, passages }, record: was };
    }
    default: {
      const invariantId = id.parse(get("invariantId"));
      return { body: { kind: "world.invariant.remove", invariantId }, record: state.invariants[invariantId] };
    }
  }
}

/** For a name the book never prints: a note that it adds no mentions. */
async function unprintedNote(db: ReturnType<typeof viewerDb>, worldId: string, body: OperationBody): Promise<string> {
  if (body.kind === "entity.alias.add") {
    const row = await db
      .selectFrom("entity_alias")
      .select("mention_count")
      .where("world_id", "=", worldId)
      .where("entity_id", "=", body.entityId)
      .where("alias", "=", body.alias)
      .executeTakeFirst();
    return row?.mention_count === 0 ? ". The book never prints it, so it adds no mentions" : "";
  }
  if (body.kind === "entity.add") {
    const row = await db.selectFrom("entity").select("mention_count").where("world_id", "=", worldId).where("id", "=", body.entityId).executeTakeFirst();
    return row?.mention_count === 0 ? ". It has no mentions in the book" : "";
  }
  return "";
}

/** Edits that join or separate entities are shown with their effect on mentions before they apply. */
const PREVIEWED: Record<string, OperationBody["kind"]> = { merge: "entity.merge", split: "entity.split" };

/** The operation a preview showed, if this submission confirms one; only a previewed kind is accepted. */
function confirmedBody(intent: string, form: FormData): OperationBody | null {
  const raw = form.get("confirmOp");
  if (typeof raw !== "string") return null;
  const body = OperationBody.parse(JSON.parse(raw));
  if (body.kind !== PREVIEWED[intent]) throw new OperationRejected("That confirmation does not match the edit.");
  return body;
}

/** Why this reader may not edit the form's world, as the form's own result; null when they may. */
async function authorizeEdit(form: FormData): Promise<EditResult> {
  if (!editingEnabled()) return { ok: false, error: new EditingOff().message };
  const allowed = await authorizeWorld(String(form.get("worldId") ?? ""), "edit");
  return allowed.ok ? null : { ok: false, error: allowed.message };
}

export async function edit(_: EditResult, form: FormData): Promise<EditResult> {
  const denied = await authorizeEdit(form);
  if (denied) return denied;
  const result = await submit(form);
  // Edits that remove the form that made them go to a page that says what changed.
  if (result && "goTo" in result) redirect(result.goTo);
  return result;
}

async function submit(form: FormData): Promise<EditResult | { goTo: string }> {
  try {
    assertEditing();
    const worldId = id.parse(form.get("worldId"));
    // A button can carry one value with its intent, after a bar: "alias.remove|Harrow".
    const raw = String(form.get("intent") ?? "");
    const bar = raw.indexOf("|");
    const intent = bar < 0 ? raw : raw.slice(0, bar);
    if (bar >= 0 && intent === "alias.remove") form.set("alias", raw.slice(bar + 1));
    const db = viewerDb();
    // Edits that remove the form that made them return to the page they came from, which shows the edit with its Undo.
    const back = (seq: number, fallback = "review") => {
      const path = String(form.get("back") ?? "");
      const base = path.startsWith(`/worlds/${worldId}/`) && !/[?#\\]|\/\//.test(path) ? path : `/worlds/${worldId}/${fallback}`;
      return { goTo: `${base}?edited=${seq}` };
    };
    if (intent === "review.reopen") {
      const reopened = await reopenRejected(db, worldId, id.parse(form.get("proposalId")));
      // The row goes from the Rejected list, so the review list it rejoined is shown instead.
      return reopened ? { goTo: `/worlds/${worldId}/review` } : { ok: false, error: "Only an item you rejected can be reopened." };
    }
    if (intent === "review.accept" || intent === "review.reject") {
      const proposalId = id.parse(form.get("proposalId"));
      if (intent === "review.reject") {
        const rejected = await rejectFlagged(db, worldId, proposalId);
        refresh();
        return rejected ? { ok: true, message: "Rejected", undoSeq: null } : { ok: false, error: "This interaction was already decided." };
      }
      const accepted = await acceptFlagged(db, worldId, proposalId);
      if (!accepted.ok) return { ok: false, error: accepted.error };
      return back(accepted.seq);
    }
    if (intent === "accept" || intent === "reject") {
      const proposalId = id.parse(form.get("proposalId"));
      if (intent === "reject") {
        const rejected = await rejectProposal(db, worldId, proposalId);
        refresh();
        return rejected ? { ok: true, message: "Rejected", undoSeq: null } : { ok: false, error: "This change was already decided." };
      }
      const accepted = await acceptProposal(db, worldId, proposalId);
      if (!accepted.ok) {
        refresh();
        return { ok: false, error: accepted.error };
      }
      return { goTo: `/worlds/${worldId}/proposals?edited=${accepted.seq}` };
    }
    const state = await currentState(db, worldId);
    const names = Object.fromEntries(Object.values(state.entities).map((e) => [e.id, e.name]));
    const devices = Object.fromEntries(Object.entries(state.devices).map(([k, d]) => [k, d.name]));
    const interactions = Object.fromEntries(Object.entries(state.interactions).map(([k, i]) => [k, `${names[i.fromId]} \u2192 ${names[i.towardId]}`]));
    if (intent === "rename" && !form.has("entityId")) {
      const parsed = worldName.safeParse(form.get("name"));
      if (!parsed.success) throw new OperationRejected(`Use a name of 1 to ${NAME_MAX} characters with at least one letter or number.`);
      const to = parsed.data;
      const operation = await db.transaction().execute(async (trx) => {
        const world = await trx.selectFrom("world").select(["name", "removed_at"]).where("id", "=", worldId).forUpdate().executeTakeFirstOrThrow();
        if (world.removed_at) throw new OperationRejected("This world is taken down and cannot be renamed.");
        if (world.name === to) throw new OperationRejected("That is already the world's name.");
        const result = await applyEditsInTransaction(trx, worldId, [{ kind: "world.rename", from: world.name, to }], "builder:form");
        if (result.rejected.length) throw new OperationRejected(result.rejected[0].reason);
        await trx.updateTable("world").set({ name: to }).where("id", "=", worldId).execute();
        return result.applied[0];
      });
      refresh();
      return { ok: true, message: describeOperation(operation.body, names), undoSeq: operation.seq };
    }
    if (intent === "look.set") {
      // The house's own worlds (the catalogue's) keep their look to the superadmin, whoever owns the row.
      const kitAllowed = await authorizeKitWorld(worldId, "edit");
      if (!kitAllowed.ok) return { ok: false, error: kitAllowed.message };
      // Read again on the server: the form names a choice, never the look itself.
      const offered = (await looksFor(db, worldId)).choices.find((c) => c.choice === form.get("choice"));
      if (!offered) return { ok: false, error: "That look is no longer on offer; reload." };
      // A kit is set as a kit, so the log says so; a look from before kits as the look it is.
      const body: OperationBody = isKit(offered.look) ? { kind: "kit.set", kit: offered.look, source: offered.source } : { kind: "look.set", look: offered.look, source: offered.source };
      const result = await applyEdits(db, worldId, [body], "builder:form");
      if (result.rejected.length) return { ok: false, error: inWords(result.rejected[0].reason, names) };
      // The chosen look's button goes, so the edit's line with Undo shows at the top of the page it came from (the Profile page unless it says).
      return back(result.applied[0].seq, "profile");
    }
    if (DERIVED_EDITS.has(intent)) {
      // What the builder proposed for the author to review (recurring scenes, seeds, standings) is, on the house's own worlds, the superadmin's alone, as a look is.
      if (MATERIAL_INTENTS.has(intent)) {
        const allowed = await authorizeKitWorld(worldId, "edit");
        if (!allowed.ok) return { ok: false, error: allowed.message };
      }
      // An invariant cites the paragraph that holds the quote given with it.
      const quote = String(form.get("quote") ?? "").trim();
      const found = quote && intent.startsWith("invariant.") ? await passageForQuote(db, worldId, null, quote) : null;
      if (found && "error" in found) return { ok: false, error: `${found.error.charAt(0).toUpperCase()}${found.error.slice(1)}.` };
      // Sheets, seats, tensions and invariants: each edit made to the record as the form showed it, under the world lock.
      const result = await db.transaction().execute(async (trx) => {
        await trx.selectFrom("world").select("id").where("id", "=", worldId).forUpdate().executeTakeFirstOrThrow();
        const now = replay(await loadOperations(trx, worldId));
        const { body, record } = derivedBody(intent, form, now, found?.address ?? null);
        if (snapshotToken(record ?? null) !== form.get("token")) throw new OperationRejected("This changed since the page was opened; reload and try again.");
        return applyEditsInTransaction(trx, worldId, [body], "builder:form");
      });
      if (result.rejected.length) return { ok: false, error: inWords(result.rejected[0].reason, names) };
      const back = String(form.get("back") ?? "");
      if (back.startsWith(`/worlds/${worldId}/`) && !/[?#\\]|\/\//.test(back)) return { goTo: `${back}?edited=${result.applied[0].seq}` };
      refresh();
      return { ok: true, message: describeOperation(result.applied[0].body, names), undoSeq: result.applied[0].seq };
    }
    if (intent === "sample.check") {
      // A verdict on one sampled item, given to the item as the page showed it.
      const kind = z.enum(SAMPLE_KINDS as [SampleKind, ...SampleKind[]]).parse(form.get("kind"));
      const itemId = id.parse(form.get("itemId"));
      const holds = z.enum(["yes", "no"]).parse(form.get("holds")) === "yes";
      const note = String(form.get("note") ?? "").trim().slice(0, DESCRIPTION_MAX) || null;
      // Checked and written under the world lock, so the verdict is given to the item as it is when it is saved.
      const saved = await db.transaction().execute(async (trx) => {
        await trx.selectFrom("world").select("id").where("id", "=", worldId).forUpdate().executeTakeFirstOrThrow();
        const record = sampleRecord(await currentState(trx, worldId), kind, itemId);
        const token = snapshotToken(record);
        if (!record || token !== form.get("token")) return false;
        const snapshot = JSON.stringify({ token, record });
        await trx
          .insertInto("sample_check")
          .values({ world_id: worldId, item_kind: kind, item_id: itemId, snapshot, holds, note })
          .onConflict((oc) => oc.columns(["world_id", "item_kind", "item_id"]).doUpdateSet({ snapshot, holds, note, checked_at: new Date() }))
          .execute();
        return true;
      });
      if (!saved) return { ok: false, error: "This item changed since the page was opened; reload and check it again." };
      refresh();
      return { ok: true, message: holds ? "Marked as holding" : "Marked as not holding", undoSeq: null };
    }
    if (RECORD_EDITS[intent]) {
      const { part, key } = RECORD_EDITS[intent];
      const recordId = id.parse(form.get(key));
      // An end must lie in the book's parts, at or after the start.
      const order = new Map((await loadColumns(db, worldId)).columns.map((c, i) => [c.address, i]));
      // Everything is decided from the world as it is under the lock: the token check, the edit, and for taking a claim as
      // true, the values it now competes with, settled in the same decision.
      const result = await db.transaction().execute(async (trx) => {
        await trx.selectFrom("world").select("id").where("id", "=", worldId).forUpdate().executeTakeFirstOrThrow();
        const now = replay(await loadOperations(trx, worldId));
        if (recordToken(now, part, recordId) !== form.get("token")) throw new OperationRejected("This changed since the page was opened; reload and try again.");
        let body = recordBody(intent, recordId, form, now);
        if (body.kind === "fact.revise" && intent === "fact.confirm") {
          const revise = body;
          const settled = settleRivals(now, { ...now.facts[recordId], says: null }, order);
          if (settled.ends.length || settled.until !== revise.until) {
            body = { kind: "batch", label: describeOperation(revise, names).replace(/^Revised/, "Took as true"), bodies: [...settled.ends, { ...revise, until: settled.until }] };
          }
        }
        if (body.kind === "fact.revise" && body.until !== null && !((order.get(body.until) ?? -1) >= (order.get(body.at) ?? Infinity))) {
          throw new OperationRejected("It cannot stop before it starts; choose a later part.");
        }
        if (body.kind === "fact.revise" && intent !== "fact.confirm" && body.status === "accepted" && !body.says) {
          // An edit that lengthens or restores a value must not overlap another value of a one-value link.
          const settled = settleRivals(now, { ...now.facts[recordId], until: body.until, status: body.status, says: body.says }, order);
          if (settled.ends.length || settled.until !== body.until) throw new OperationRejected("That would overlap another value it can hold only one of; end or dispute that one first.");
        }
        return applyEditsInTransaction(trx, worldId, [body], "builder:form");
      });
      if (result.rejected.length) return { ok: false, error: inWords(result.rejected[0].reason, names) };
      // The row a record edit came from changes shape or goes, so the edit's line with Undo shows on the page it returns to.
      return back(result.applied[0].seq);
    }
    if (intent.startsWith("relationship.")) {
      const body = await relationshipBody(intent, form, state, db, worldId);
      // A revision or removal applies only to the moment as the form showed it.
      const shown = form.get("token");
      const guard = shown
        ? (now: WorldState) => {
            return interactionToken(now, String(form.get("interactionId"))) === shown
              ? null
              : "This moment changed since the page was opened; reload and try again.";
          }
        : intent === "relationship.interact"
          ? undefined
          : () => "This form is out of date; reload the page.";
      const result = await applyEdits(db, worldId, [body], "builder:form", null, guard);
      if (result.rejected.length) return { ok: false, error: inWords(result.rejected[0].reason, names) };
      if (body.kind === "relationship.remove") return back(result.applied[0].seq);
      refresh();
      return { ok: true, message: describeOperation(body, names, devices, interactions), undoSeq: result.applied[0].seq };
    }
    const confirmed = PREVIEWED[intent] ? confirmedBody(intent, form) : null;
    const body = intent === "undo" ? await undoBody(db, worldId, z.coerce.number().int().parse(form.get("seq"))) : (confirmed ?? bodyFor(intent, form, state));
    if (body.kind === "world.rename.undo") {
      const operation = await db.transaction().execute(async (trx) => {
        const world = await trx.selectFrom("world").select("name").where("id", "=", worldId).forUpdate().executeTakeFirstOrThrow();
        const ops = await loadOperations(trx, worldId);
        const target = ops.find((op) => op.seq === body.seq);
        if (!target || target.body.kind !== "world.rename" || target.layer !== "curator") {
          throw new OperationRejected("That world rename is no longer available to undo.");
        }
        if (ops.some((op) => op.body.kind === "world.rename.undo" && op.body.seq === body.seq)) {
          throw new OperationRejected("That world rename has already been undone.");
        }
        if (world.name !== target.body.to) throw new OperationRejected("The world's name has changed since that rename.");
        const result = await applyEditsInTransaction(trx, worldId, [body], "builder:form");
        if (result.rejected.length) throw new OperationRejected(result.rejected[0].reason);
        await trx.updateTable("world").set({ name: target.body.from }).where("id", "=", worldId).execute();
        return result.applied[0];
      });
      refresh();
      return { ok: true, message: describeOperation(operation.body, names), undoSeq: null };
    }
    // What changes a world's look, kit or brief (the brief form, or an undo of one of those) is held to the same house rule.
    if (changesLookOrBrief(body) || changesReviewedMaterial(body)) {
      const kitAllowed = await authorizeKitWorld(worldId, "edit");
      if (!kitAllowed.ok) return { ok: false, error: kitAllowed.message };
    }
    const message = describeOperation(body, names, devices);

    // Confirm applies exactly what the preview showed, and only while the world is as it was then.
    const stale = confirmed && Number(form.get("confirmSeq")) !== state.seq;
    if (PREVIEWED[intent] && (!confirmed || stale)) {
      const preview = await previewEdits(db, worldId, [body], state);
      if (!preview.ok) return { ok: false, error: inWords(preview.reason, names) };
      const lead = stale ? "The world changed since the preview. " : "";
      return { ok: "preview", message: lead + message, effects: preview.effects, op: JSON.stringify(body), seq: state.seq };
    }

    // A rule edit applies only to the rule the form showed; a rule removed since is not brought back.
    const ruleGuard =
      (body.kind === "world.rule.set" || body.kind === "world.rule.remove") && form.get("ruleId")
        ? (now: WorldState) => (snapshotToken(now.rules[body.ruleId] ?? null) === form.get("token") ? null : "This rule changed or was removed since the page was opened; reload.")
        : undefined;
    const result = await db.transaction().execute(async (trx) => {
      const applied = await applyEditsInTransaction(trx, worldId, [body], "builder:form", null, ruleGuard);
      if (body.kind === "undo" && applied.applied.length) await syncReviewed(trx, worldId, applied.state);
      return applied;
    });
    if (result.rejected.length) return { ok: false, error: inWords(result.rejected[0].reason, names) };
    const seq = result.applied[0].seq;
    // The author's pages ask to come back to themselves, where the edit's line with Undo shows.
    if (body.kind === "entity.check" || (form.get("back") && (body.kind === "entity.merge" || body.kind === "entity.retire" || body.kind === "entity.restore"))) {
      return back(seq, "people");
    }
    if (body.kind === "entity.merge" || body.kind === "entity.retire" || body.kind === "entity.restore") {
      return { goTo: `/worlds/${worldId}/entities/${body.kind === "entity.merge" ? body.fromId : body.entityId}?edited=${seq}` };
    }
    refresh();
    const unprinted = await unprintedNote(db, worldId, body);
    if (body.kind === "entity.add" || body.kind === "entity.split") {
      const newId = body.kind === "entity.add" ? body.entityId : body.newEntityId;
      return { ok: true, message: message + unprinted, undoSeq: seq, href: `/worlds/${worldId}/entities/${newId}` };
    }
    return { ok: true, message: message + unprinted, undoSeq: body.kind === "undo" ? null : seq };
  } catch (e) {
    if (e instanceof OperationRejected || e instanceof EditingOff) return { ok: false, error: e.message };
    if (e instanceof z.ZodError) return { ok: false, error: e.issues.map((i) => i.message).join("; ") };
    if (e instanceof SyntaxError) return { ok: false, error: "That confirmation could not be read; preview again." };
    throw e;
  }
}

/**
 * Who pays for an author's model call, settled before it is scheduled: their own key when they have one and it opens, else
 * the site's, but only for the superadmin or an author the superadmin has allowed the site's keys. Never the site's by
 * default: a key that went missing since the check leaves nobody to pay, and the call is not made.
 */
async function editPayer(db: Db, reader: Reader | null): Promise<Payer | null> {
  const who = await whoBuilds(db);
  const payer = await payerFor(db, who.keyOwner, { readerId: who.readerId });
  return who.keyOwner ? (payer.readerPaid ? payer : null) : reader?.canBuildOnSiteKeys ? payer : null;
}

export type AskResult = { error: string } | null;

/** Starts an instruction run and goes to Proposals, or back to the page that sent it; the model call finishes after the response. */
export async function ask(_: AskResult, form: FormData): Promise<AskResult> {
  let target: string;
  try {
    assertEditing();
    const worldId = id.parse(form.get("worldId"));
    const allowed = await authorizeWorld(worldId, "spend");
    if (!allowed.ok) return { error: allowed.message };
    const focus = form.get("entityId") ? id.parse(form.get("entityId")) : null;
    const instruction = z
      .string()
      .trim()
      .min(1, "Type an instruction first.")
      .max(INSTRUCTION_MAX, `Keep it under ${INSTRUCTION_MAX} characters.`)
      .parse(form.get("instruction") ?? "");
    const db = viewerDb();
    const payer = await editPayer(db, allowed.reader);
    if (!payer) return { error: NEEDS_KEY };
    const runId = await createEditRun(db, worldId, instruction, focus);
    after(() => payer.run(() => proposeEdits(db, worldId, runId, instruction, focus)));
    // The Questions page asks from its own form, and the answers come back there as questions.
    target = form.get("back") === "questions" ? `/worlds/${worldId}/questions` : `/worlds/${worldId}/proposals#run-${runId}`;
  } catch (e) {
    if (e instanceof EditingOff) return { error: e.message };
    if (e instanceof z.ZodError) return { error: e.issues.map((i) => i.message).join("; ") };
    throw e;
  }
  redirect(target);
}

/** `kept` and `left` are, for a bulk keep, the questions it kept and how many it could not. */
export type AnswerResult = { ok: true; undo: Undo; kept?: string[]; left?: number } | { ok: false; error: string };

const AnswerInput = z.object({
  worldId: id,
  proposalId: id,
  answer: z.discriminatedUnion("kind", [z.object({ kind: z.literal("keep") }), z.object({ kind: z.literal("leave") }), z.object({ kind: z.literal("change"), picks: z.partialRecord(z.enum(AXES), z.string().max(40)) })]),
});

const UndoToken = z.object({ decisions: z.array(z.object({ proposalId: id, seq: z.number().int().positive().nullable(), version: z.string().regex(/^\d{1,20}$/).optional() })).max(300) });

/** The result of an answer, or why it could not be given; Zod, editing-off and not-yours errors become words. */
async function authorizedAnswer<T extends { worldId: string }>(parse: () => T, run: (input: T) => Promise<AnswerResult>): Promise<AnswerResult> {
  try {
    assertEditing();
    const input = parse();
    const allowed = await authorizeWorld(input.worldId, "edit");
    if (!allowed.ok) return { ok: false, error: allowed.message };
    const result = await run(input);
    refresh();
    return result;
  } catch (e) {
    if (e instanceof EditingOff) return { ok: false, error: e.message };
    if (e instanceof z.ZodError) return { ok: false, error: e.issues.map((i) => i.message).join("; ") };
    throw e;
  }
}

/** One answer to one question: keep it as read, change it on its scale, or leave it out. */
export async function answer(input: unknown): Promise<AnswerResult> {
  return authorizedAnswer(
    () => AnswerInput.parse(input),
    async ({ worldId, proposalId, answer: given }) => answerQuestion(viewerDb(), worldId, proposalId, given),
  );
}

/** Keeps as read the listed questions where only the strength of a word was doubted. */
export async function keepAsRead(input: unknown): Promise<AnswerResult> {
  return authorizedAnswer(
    () => z.object({ worldId: id, ids: z.array(id).max(300) }).parse(input),
    async ({ worldId, ids }) => {
      const done = await keepStrengthDoubts(viewerDb(), worldId, ids);
      return done.kept ? { ok: true, undo: done.undo, kept: done.keptIds, left: done.left } : { ok: false, error: "None of these could be kept as read." };
    },
  );
}

/** Takes an answer or a bulk keep back. */
export async function takeBack(input: unknown): Promise<AnswerResult> {
  return authorizedAnswer(
    () => z.object({ worldId: id, undo: UndoToken }).parse(input),
    async ({ worldId, undo }) => {
      const done = await undoAnswers(viewerDb(), worldId, undo);
      return done.ok ? { ok: true, undo: { decisions: [] } } : done;
    },
  );
}

/**
 * "Not quite" on a line of a page: the author's words about the line go to the model as an instruction about that entity
 * (never the line's own text, which comes from the book), and the changes it proposes wait in Questions. The page stays.
 */
export type NotQuiteResult = { error: string } | { sent: true } | null;

export async function notQuite(_: NotQuiteResult, form: FormData): Promise<NotQuiteResult> {
  try {
    assertEditing();
    const worldId = id.parse(form.get("worldId"));
    const allowed = await authorizeWorld(worldId, "spend");
    if (!allowed.ok) return { error: allowed.message };
    const entityId = id.parse(form.get("entityId"));
    const instruction = notQuiteInstruction(form);
    const label = sheetLines(String(form.get("kind"))).find(([f]) => f === form.get("field"))?.[1] ?? "";
    const text = await savedLine(viewerDb(), worldId, entityId, String(form.get("field")));
    const db = viewerDb();
    const payer = await editPayer(db, allowed.reader);
    if (!payer) return { error: NEEDS_KEY };
    const runId = await createEditRun(db, worldId, instruction, entityId);
    after(() => payer.run(() => proposeEdits(db, worldId, runId, instruction, entityId, text ? { label, text } : null)));
    return { sent: true };
  } catch (e) {
    if (e instanceof EditingOff || e instanceof OperationRejected) return { error: e.message };
    if (e instanceof z.ZodError) return { error: e.issues.map((i) => i.message).join("; ") };
    throw e;
  }
}
