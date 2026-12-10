// What the Material page's review buttons and forms ask for, as the operation each makes: approve, hide or take back a native
// situation, a story seed or a judged standing, edit its words, or remove it. Every edit is made to the record as the form
// showed it (actions.ts checks its fingerprint under the world's lock). Pure: no database, no session.
import { z } from "zod";
import { AXES, MATERIAL_STATUS, NAME_MAX, SEED_PREMISE_MAX, standingKey, Standing, TEXT_MAX, type MaterialStatus, type OperationBody } from "@/src/world/operations";
import { OperationRejected, type WorldState } from "@/src/world/reducer";

export const MATERIAL_KINDS = ["situation", "seed", "standing"] as const;
export const MATERIAL_ACTIONS = ["approve", "hide", "reset", "edit", "remove"] as const;
type Kind = (typeof MATERIAL_KINDS)[number];

/** Every intent of the Material page's review buttons: "situation.approve", "seed.hide", "standing.edit"… */
export const MATERIAL_INTENTS = new Set<string>(MATERIAL_KINDS.flatMap((k) => MATERIAL_ACTIONS.map((a) => `${k}.${a}`)));

const STATUS: Record<"approve" | "hide" | "reset", MaterialStatus> = { approve: "approved", hide: "hidden", reset: "proposed" };
const id = z.uuid();
const field = (name: string, max: number) => z.string({ error: `${name} is missing.` }).trim().min(1, `${name} is empty.`).max(max, `${name} is over ${max} characters.`);

/** The record a form of this intent is about, as it is now: what its fingerprint is taken of. */
export function materialRecord(intent: string, form: FormData, state: WorldState): unknown {
  const [kind] = intent.split(".") as [Kind];
  const get = (key: string) => String(form.get(key) ?? "");
  if (kind === "situation") return state.situations?.[get("situationId")];
  if (kind === "seed") return state.seeds?.[get("seedId")];
  return state.standings?.[standingKey(get("fromId"), get("towardId"))];
}

export function materialBody(intent: string, form: FormData, state: WorldState): OperationBody {
  const [kind, action] = intent.split(".") as [Kind, (typeof MATERIAL_ACTIONS)[number]];
  const get = (key: string) => form.get(key);
  const status = action === "approve" || action === "hide" || action === "reset" ? STATUS[action] : null;
  if (kind === "situation") {
    const situationId = id.parse(get("situationId"));
    const was = state.situations?.[situationId];
    if (!was) throw new OperationRejected("No such recurring scene.");
    if (action === "remove") return { kind: "situation.remove", situationId };
    if (status) return { kind: "situation.revise", situationId, ...was, status };
    const roles = String(get("roles") ?? "").split(",").map((r) => r.trim()).filter(Boolean);
    return { kind: "situation.revise", situationId, ...was, name: field("Name", NAME_MAX).parse(get("name")), setting: field("Setting", TEXT_MAX).parse(get("setting")), shape: field("Shape", TEXT_MAX).parse(get("shape")), roles };
  }
  if (kind === "seed") {
    const seedId = id.parse(get("seedId"));
    const was = state.seeds?.[seedId];
    if (!was) throw new OperationRejected("No such story seed.");
    if (action === "remove") return { kind: "seed.remove", seedId };
    if (status) return { kind: "seed.revise", seedId, ...was, status };
    return { kind: "seed.revise", seedId, ...was, premise: field("Premise", SEED_PREMISE_MAX).parse(get("premise")) };
  }
  const [fromId, towardId] = [id.parse(get("fromId")), id.parse(get("towardId"))];
  const was = state.standings?.[standingKey(fromId, towardId)];
  if (!was) throw new OperationRejected("No such standing.");
  if (action === "remove") return { kind: "standing.remove", fromId, towardId };
  const base = { kind: "standing.set" as const, ...was };
  if (status) return { ...base, status };
  const standings = AXES.flatMap((axis) => {
    const word = String(get(axis) ?? "");
    return word ? [Standing.parse({ axis, word })] : [];
  });
  if (!standings.length) throw new OperationRejected("Choose at least one standing.");
  return { ...base, standings, arc: field("Arc", TEXT_MAX).parse(get("arc")) };
}

export { MATERIAL_STATUS };
