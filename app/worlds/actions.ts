"use server";
// The builder's edits. Every action is a public POST endpoint: each checks the editing switch and validates its input.

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { acceptProposal, createEditRun, INSTRUCTION_MAX, proposeEdits, rejectProposal } from "@/src/builder/edit/run";
import { describeOperation, inWords } from "@/src/world/describe";
import {
  applyEdits,
  assertEditing,
  currentState,
  EditingOff,
  newDeviceId,
  newEntityId,
  previewEdits,
  undoBody,
  type Effect,
} from "@/src/world/edits";
import { ENTITY_KINDS, OperationBody, PROFILE_FIELDS, VOICE_ASPECTS } from "@/src/world/operations";
import { OperationRejected, type WorldState } from "@/src/world/reducer";
import { viewerDb } from "@/src/viewer/queries";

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
      return { kind: "entity.merge", fromId: from.id, intoId: byName(state, from.kind, field("Into").parse(get("into"))) };
    }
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
    default:
      throw new OperationRejected(`Unknown edit: ${intent}`);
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

export async function edit(_: EditResult, form: FormData): Promise<EditResult> {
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
    const confirmed = PREVIEWED[intent] ? confirmedBody(intent, form) : null;
    const body = intent === "undo" ? await undoBody(db, worldId, z.coerce.number().int().parse(form.get("seq"))) : (confirmed ?? bodyFor(intent, form, state));
    const message = describeOperation(body, names, devices);

    // Confirm applies exactly what the preview showed, and only while the world is as it was then.
    const stale = confirmed && Number(form.get("confirmSeq")) !== state.seq;
    if (PREVIEWED[intent] && (!confirmed || stale)) {
      const preview = await previewEdits(db, worldId, [body], state);
      if (!preview.ok) return { ok: false, error: inWords(preview.reason, names) };
      const lead = stale ? "The world changed since the preview. " : "";
      return { ok: "preview", message: lead + message, effects: preview.effects, op: JSON.stringify(body), seq: state.seq };
    }

    const result = await applyEdits(db, worldId, [body], "builder:form");
    if (result.rejected.length) return { ok: false, error: inWords(result.rejected[0].reason, names) };
    const seq = result.applied[0].seq;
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

export type AskResult = { error: string } | null;

/** Starts an instruction run and goes to Proposals; the model call finishes after the response. */
export async function ask(_: AskResult, form: FormData): Promise<AskResult> {
  let target: string;
  try {
    assertEditing();
    const worldId = id.parse(form.get("worldId"));
    const focus = form.get("entityId") ? id.parse(form.get("entityId")) : null;
    const instruction = z
      .string()
      .trim()
      .min(1, "Type an instruction first.")
      .max(INSTRUCTION_MAX, `Keep it under ${INSTRUCTION_MAX} characters.`)
      .parse(form.get("instruction") ?? "");
    const db = viewerDb();
    const runId = await createEditRun(db, worldId, instruction, focus);
    after(() => proposeEdits(db, worldId, runId, instruction, focus));
    target = `/worlds/${worldId}/proposals#run-${runId}`;
  } catch (e) {
    if (e instanceof EditingOff) return { error: e.message };
    if (e instanceof z.ZodError) return { error: e.issues.map((i) => i.message).join("; ") };
    throw e;
  }
  redirect(target);
}
