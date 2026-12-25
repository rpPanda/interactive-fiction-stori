// What a person's or a place's page reads: the sheet in the order a stranger would read it, which pages the author has
// called right, and which characters stories meet most. Server code only.
import type { Db } from "@/src/db";
import { OperationRejected } from "@/src/world/reducer";
import { SHEET_FIELDS, type OperationBody, type SheetSnapshot } from "@/src/world/operations";

/** A sheet's lines in reading order, each with the words an author sees. A kind's fields not listed here are not shown on its page. */
const PERSON_LINES = [
  ["summary", "Who they are"],
  ["age", "Age"],
  ["traits", "What they’re like"],
  ["speech", "How they speak"],
  ["wants", "What they want"],
  ["fears", "What they fear"],
  ["status", "Their place in the world"],
  ["secrets", "Secrets"],
] as const;

const PLACE_LINES = [
  ["summary", "What it is"],
  ["feel", "How it feels"],
  ["contents", "What’s there"],
  ["connections", "How it connects"],
] as const;

export type SheetLine = readonly [field: string, label: string];

export function sheetLines(kind: string): readonly SheetLine[] {
  const lines: readonly SheetLine[] = kind === "place" ? PLACE_LINES : kind === "character" ? PERSON_LINES : [];
  const known = (SHEET_FIELDS[kind as keyof typeof SHEET_FIELDS] ?? []) as readonly string[];
  return lines.filter(([field]) => known.includes(field));
}

/** One entity's sheet, and the paragraphs it cites. */
export async function getSheet(db: Db, worldId: string, entityId: string) {
  const row = await db.selectFrom("world_derived").select("sheets").where("world_id", "=", worldId).executeTakeFirst();
  const sheet = Object.fromEntries(
    Object.entries(((row?.sheets ?? {}) as unknown as Record<string, SheetSnapshot>)[entityId] ?? {}).filter(([field]) => field !== "samples"),
  );
  const addresses = [...new Set(Object.values(sheet).flatMap((l) => l.passages))];
  const blocks = addresses.length ? await db.selectFrom("block").select(["address", "text"]).where("address", "in", addresses).execute() : [];
  return { sheet, texts: new Map(blocks.map((b) => [b.address!, b.text])) };
}

/**
 * The entities whose page the author called right and has not since taken back, read from the log's check and undo
 * operations alone (the way readiness is), so it costs one query, not a replay.
 */
export async function checkedEntities(db: Db, worldId: string): Promise<Set<string>> {
  const rows = await db
    .selectFrom("operation")
    .select(["kind", "payload"])
    .where("world_id", "=", worldId)
    .where("kind", "in", ["entity.check", "undo"])
    .orderBy("seq")
    .execute();
  const checked = new Set<string>();
  for (const { kind, payload } of rows) {
    if (kind === "entity.check") {
      checked.add((payload as Extract<OperationBody, { kind: "entity.check" }>).entityId);
      continue;
    }
    for (const change of (payload as Extract<OperationBody, { kind: "undo" }>).changes) {
      if (change.part !== "check") continue;
      if (change.before) checked.add(change.key);
      else checked.delete(change.key);
    }
  }
  return checked;
}

export interface MainPerson {
  id: string;
  name: string;
  description: string;
  mentions: number;
  checked: boolean;
}

/**
 * The people stories meet most: the active characters the build wrote a sheet for, which it does for the most-named of the
 * book and for each part's leads. The most-named first.
 */
export async function mainPeople(db: Db, worldId: string): Promise<MainPerson[]> {
  const [row, characters, checked] = await Promise.all([
    db.selectFrom("world_derived").select("sheets").where("world_id", "=", worldId).executeTakeFirst(),
    db
      .selectFrom("entity")
      .select(["id", "name", "description", "mention_count"])
      .where("world_id", "=", worldId)
      .where("kind", "=", "character")
      .where("status", "=", "active")
      .orderBy("mention_count", "desc")
      .orderBy("name")
      .execute(),
    checkedEntities(db, worldId),
  ]);
  const sheets = (row?.sheets ?? {}) as unknown as Record<string, SheetSnapshot>;
  return characters
    .filter((c) => Object.keys(sheets[c.id] ?? {}).some((field) => field !== "samples"))
    .map((c) => ({ id: c.id, name: c.name, description: c.description, mentions: c.mention_count, checked: checked.has(c.id) }));
}

/** How many of the main people the author has checked. */
export async function peopleChecked(db: Db, worldId: string): Promise<{ checked: number; total: number }> {
  const people = await mainPeople(db, worldId);
  return { checked: people.filter((p) => p.checked).length, total: people.length };
}

export const NOT_QUITE_MAX = 500;

/** The saved text of one sheet line, read from the world, for "Not quite" to hand the model as reference. Null when there is none. */
export async function savedLine(db: Db, worldId: string, entityId: string, field: string): Promise<string | null> {
  const { sheet } = await getSheet(db, worldId, entityId);
  return Object.hasOwn(sheet, field) ? sheet[field].text : null;
}

/**
 * The instruction "Not quite" sends: the author's own words about a line, named by its label on the sheet. What the page
 * showed on that line is never part of it (the form's other fields are ignored), so nothing derived from the book can
 * reach the model as an instruction.
 */
export function notQuiteInstruction(form: FormData): string {
  const field = String(form.get("field") ?? "");
  const said = String(form.get("said") ?? "").trim();
  if (!said) throw new OperationRejected("Say what is not quite right first.");
  const label = sheetLines(String(form.get("kind") ?? "")).find(([f]) => f === field)?.[1];
  if (!label) throw new OperationRejected("That is not a line of a page.");
  return `The author says the \u201c${label}\u201d line on this page is not quite right: ${said.slice(0, NOT_QUITE_MAX)}`;
}
