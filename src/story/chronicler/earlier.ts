// What a reader's earlier stories left true of the people a later story may put on stage (plan/book-engine/f-per-reader-world.md,
// F4): for each person of the reader's world, a few plain lines from its operations, as the chapter writer reads them. The
// story's own changes are left out (they are the story, not what came before it), a claim reads as what someone says, and a
// belief as what someone thinks. Lines are text the chronicler stored after its checks; the writer's prompt wraps them as data.
import type { Db } from "@/src/db";
import { describeChange, loadReaderOperations, partiesOf, readerSnapshot } from "@/src/world/reader-world";

/** The most lines kept for one person: the latest. */
export const EARLIER_LINES = 6;

/**
 * The lines of a reader's world about each person, by every name the person has, from the changes made by stories other than
 * `forStory`, and, with `upTo`, only the first that many (the world as the story that reads it began in it). Empty for a world
 * no earlier story has changed.
 */
export async function earlierLines(db: Db, readerWorldId: string, forStory: string, upTo?: number): Promise<Record<string, string[]>> {
  const ops = (await loadReaderOperations(db, readerWorldId)).filter((o) => o.storyId !== forStory && (upTo === undefined || o.seq <= upTo));
  if (!ops.length) return {};
  const { state } = await readerSnapshot(db, readerWorldId, upTo);
  const lines = new Map<string, string[]>();
  const put = (id: string, line: string) => lines.set(id, [...(lines.get(id) ?? []), line]);
  for (const op of ops) {
    const b = op.body;
    if (op.actor === "reflection" && b.kind === "fact.state" && b.says) {
      put(b.says, `${state.entities[b.says]?.name ?? "Someone"} believes: ${b.note}`);
      continue;
    }
    if (b.kind === "entity.add") {
      put(b.entityId, b.description || "Joined this world.");
      continue;
    }
    const line = describeChange(state, b);
    for (const id of new Set(partiesOf(b))) put(id, line);
  }
  const out: Record<string, string[]> = {};
  for (const [id, list] of lines) {
    const entity = state.entities[id];
    if (!entity || entity.status !== "active") continue;
    for (const name of [entity.name, ...entity.aliases]) out[name] = [...(out[name] ?? []), ...list.slice(-EARLIER_LINES)];
  }
  return out;
}
