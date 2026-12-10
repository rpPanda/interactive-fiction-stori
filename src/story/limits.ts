// What an author said of one character for every story in the world (Engine H4, world.controls.set): "never the culprit",
// "never appears". A closed list of rules on a named character, so code enforces it: the planner's cast is refused when it
// breaks one (castProblems), and a person who never appears is out of every list the planner and the casting read.
import type { Db } from "@/src/db";
import { controlsAt } from "@/src/world/controls-read";
import { LIMIT_RULES, type LimitRule } from "@/src/world/operations";

export interface NamedLimit {
  /** The world's name for the character. */
  name: string;
  rule: LimitRule;
}

/** The author's limits at a seq of the world's log (the latest when none), each with the character's name. A character the world no longer has is dropped. */
export async function namedLimits(db: Db, worldId: string, seq?: number | string | null): Promise<NamedLimit[]> {
  const limits = (await controlsAt(db, worldId, seq ?? null)).limits ?? [];
  if (!limits.length) return [];
  const rows = await db.selectFrom("entity").select(["id", "name"]).where("world_id", "=", worldId).where("id", "in", limits.map((l) => l.entityId)).execute();
  const names = new Map(rows.map((r) => [r.id, r.name]));
  return limits.flatMap((l) => (names.has(l.entityId) ? [{ name: names.get(l.entityId)!, rule: l.rule }] : []));
}

/** The names of the characters who never appear. */
export const neverAppear = (limits: readonly NamedLimit[] | undefined): string[] => (limits ?? []).filter((l) => l.rule === "never-appears").map((l) => l.name);

/** What a plan's cast and threads may not do under the limits: name no one of them as the story's answer. Who never appears is kept out of the candidates and the names the story may use (casting.ts), so a cast that has them is refused there. */
export function limitProblems(
  plan: { cast: { key: string; name: string; worldName: string | null }[]; threads?: { answer?: { target?: string | null } }[] },
  limits: readonly NamedLimit[] | undefined,
): string[] {
  const never = new Set((limits ?? []).filter((l) => l.rule === "never-culprit").map((l) => l.name));
  const kept = new Set(neverAppear(limits));
  const problems: string[] = [];
  for (const t of plan.threads ?? []) {
    const member = t.answer?.target ? plan.cast.find((c) => c.key === t.answer!.target) : undefined;
    if (member?.worldName && never.has(member.worldName)) problems.push(`cast member "${member.name}" cannot be the one the story's answer names: the world's author has ruled it out; choose someone else`);
  }
  for (const c of plan.cast) if (c.worldName && kept.has(c.worldName)) problems.push(`cast member "${c.name}" is kept out of every story in this world by its author; cast someone else`);
  return problems;
}

export { LIMIT_RULES };
