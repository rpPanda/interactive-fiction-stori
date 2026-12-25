// Usage: npx tsx scripts/world-audit.ts --world <world id>
// What a world gives the story writer, read-only and with no model calls: how many characters and places have sheets, which of
// the 40 most-named characters lack a sheet or a speech line, whether each speech line's cited paragraphs hold quoted speech
// (and whether the character is named beside it), the voice passages and anchor the writer is sent, and which profile lines
// reach it. Writes a Markdown report to ~/.opencode/plan/story-quality/world-audit/: it quotes the book, so never into the repo.
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { sql } from "kysely";
import { bookParagraphs } from "@/src/builder/anchor/run";
import { createDb, type Db } from "@/src/db";
import { lockToLocalDatabase } from "@/src/db/local-only";
import { namedLimits, neverAppear } from "@/src/story/limits";
import { voicePassageAddresses, voiceProfile } from "@/src/story/telling/context";
import { speechSplit } from "@/src/story/telling/prose-stats";
import { typeset } from "@/src/story/telling/typeset";
import { AUDIENCE, CHARACTERS, loadWorldMaterial, passageTexts } from "@/src/story/world";
import { PROFILE_FIELDS, VOICE_ASPECTS } from "@/src/world/operations";
import { publishedPin } from "@/src/world/snapshot";

interface Line {
  text: string;
  passages: string[];
}
type Sheets = Record<string, Record<string, Line>>;

export interface Audit {
  world: { id: string; name: string };
  /** The version a story pins to, when the author has published one; null when none is. */
  published: number | null;
  counts: { characters: number; withSheet: number; places: number; placesWithSheet: number };
  /** The most-named characters the story creator reads (the list `loadWorldMaterial` builds), with what each has. */
  mostNamed: { id: string; name: string; mentions: number; sheet: boolean; speech: boolean }[];
  /** One row per character with a speech line. */
  speech: { id: string; name: string; cited: number; inBook: number; naming: number; quoted: number; beside: boolean }[];
  share: { speech: number; quoted: number; beside: number; paragraphs: number; naming: number };
  voice: { address: string; found: boolean; words: number; opening: string }[];
  anchor: { addresses: string[]; found: number; words: number; opening: string } | null;
  profile: { line: string; from: string; reaches: boolean }[];
}

const wordsOf = (text: string) => text.split(/\s+/).filter(Boolean);
const openingOf = (text: string) => {
  const words = wordsOf(text);
  return `${words.slice(0, 8).join(" ")}${words.length > 8 ? " …" : ""}`;
};

/**
 * What the writer is sent for one world, from the live projection: the world a story pinned to the latest seq gets, since the
 * projection is rewritten with every change to the log. Writes nothing; `auditReadOnly` is the way in.
 */
export async function auditWorld(db: Db, worldId: string): Promise<Audit> {
  const material = await loadWorldMaterial(db, worldId);
  const book = await bookParagraphs(db, worldId);
  const at = new Map(book.map((p, i) => [p.address, i]));
  // The entities each paragraph names, as the builder's own name and alias matcher counted them.
  const named = new Map<string, Set<string>>();
  const mentions = await db.selectFrom("entity_mention").innerJoin("block", "block.id", "entity_mention.block_id").select(["entity_mention.entity_id", "block.address"]).where("entity_mention.world_id", "=", worldId).execute();
  for (const m of mentions) if (m.address) named.set(m.address, (named.get(m.address) ?? new Set<string>()).add(m.entity_id));
  const people = await db.selectFrom("entity").select(["id", "name", "kind", "mention_count"]).where("world_id", "=", worldId).where("status", "=", "active").orderBy("mention_count", "desc").orderBy("name").orderBy("id").execute();
  const sheets = ((await db.selectFrom("world_derived").select("sheets").where("world_id", "=", worldId).executeTakeFirst())?.sheets ?? {}) as unknown as Sheets;
  const kept = neverAppear(await namedLimits(db, worldId));
  const characters = people.filter((e) => e.kind === "character");
  const places = people.filter((e) => e.kind === "place");
  const hasSheet = (id: string) => Object.keys(sheets[id] ?? {}).some((field) => field !== "samples");

  const counts = { characters: characters.length, withSheet: characters.filter((c) => hasSheet(c.id)).length, places: places.length, placesWithSheet: places.filter((p) => hasSheet(p.id)).length };
  const mostNamed = characters
    .slice(0, CHARACTERS)
    .filter((c) => !kept.includes(c.name))
    .map((c) => ({ id: c.id, name: c.name, mentions: c.mention_count, sheet: hasSheet(c.id), speech: Boolean(sheets[c.id]?.speech) }));
  // Speech is a quotation the project's splitter reads as dialogue. "Beside" means the character is named in a quoted paragraph
  // or in the paragraph before or after it.
  const speech = characters.flatMap((c) => {
    const line = sheets[c.id]?.speech;
    if (!line) return [];
    const cited = line.passages.flatMap((a) => (at.has(a) ? [at.get(a)!] : []));
    const naming = cited.filter((i) => named.get(book[i].address)?.has(c.id)).length;
    const quoted = cited.filter((i) => speechSplit([typeset(book[i].text)]).dialogue > 0);
    const beside = quoted.some((i) => [i - 1, i, i + 1].some((j) => j >= 0 && j < book.length && named.get(book[j].address)?.has(c.id)));
    return [{ id: c.id, name: c.name, cited: line.passages.length, inBook: cited.length, naming, quoted: quoted.length, beside }];
  });
  const share = {
    speech: speech.length,
    quoted: speech.filter((s) => s.quoted > 0).length,
    beside: speech.filter((s) => s.beside).length,
    paragraphs: speech.reduce((n, s) => n + s.inBook, 0),
    naming: speech.reduce((n, s) => n + s.naming, 0),
  };

  // Read as the writer reads them (`passageTexts`), not from the book's paragraph list: a passage that list lacks still reaches the writer.
  const voice = await Promise.all(
    voicePassageAddresses(material).map(async (address) => {
      const texts = await passageTexts(db, [address]);
      return { address, found: texts.length > 0, words: texts.reduce((n, t) => n + wordsOf(t).length, 0), opening: texts.length ? openingOf(texts[0]) : "" };
    }),
  );
  const anchorTexts = await passageTexts(db, material.anchor?.passages ?? []);
  const anchor = material.anchor
    ? { addresses: material.anchor.passages, found: anchorTexts.length, words: anchorTexts.reduce((n, t) => n + wordsOf(t).length, 0), opening: anchorTexts.length ? openingOf(anchorTexts[0]) : "" }
    : null;

  // The voice sheet the writer is given, for a story begun with settings.outputCheck, where the lore rules are. A line reaches the
  // writer only as a whole bullet of it, so a line that is part of a longer bullet does not.
  const sent = new Set(voiceProfile(material, true).split("\n"));
  const profile = [
    ...material.profile.filter((p) => (PROFILE_FIELDS as readonly string[]).includes(p.field)).map((p) => ({ line: p.text, from: `profile: ${p.field}`, bullet: `- ${p.text}` })),
    ...material.voice.map((v) => ({ line: v.text, from: (VOICE_ASPECTS as readonly string[]).includes(v.field) ? `voice: ${v.field}` : `device: ${v.field}`, bullet: `- ${v.text}` })),
    ...(material.rules ?? []).map((line) => ({ line, from: "lore rule", bullet: `- How this world works: ${line}` })),
    ...(material.rating ? [{ line: AUDIENCE[material.rating].models, from: "rating", bullet: `- ${AUDIENCE[material.rating].models}` }] : []),
  ].map(({ bullet, ...l }) => ({ ...l, reaches: sent.has(bullet) }));

  return { world: { id: worldId, name: material.name }, published: await publishedPin(db, worldId), counts, mostNamed, speech, share, voice, anchor, profile };
}

/** The audit in a transaction the database refuses to write in, so reading a world cannot change it. */
export function auditReadOnly(db: Db, worldId: string): Promise<Audit> {
  return db.transaction().execute(async (trx) => {
    await sql`set transaction read only`.execute(trx);
    return auditWorld(trx, worldId);
  });
}

const cell = (text: string | number) => String(text).replace(/\s+/g, " ").replace(/\|/g, "\\|");
const pct = (part: number, whole: number) => (whole ? `${Math.round((100 * part) / whole)}%` : "n/a");

export function renderReport(a: Audit): string {
  const missing = a.mostNamed.filter((m) => !m.sheet || !m.speech);
  const share = `Share of sheets with a speech line whose cited paragraphs contain quoted speech: ${a.share.quoted} of ${a.share.speech} (${pct(a.share.quoted, a.share.speech)}). Of those speech lines, ${a.share.beside} of ${a.share.quoted} (${pct(a.share.beside, a.share.quoted)}) name the character beside a quotation.`;
  const published =
    a.published === null
      ? "No version is published, so a story begun now pins the latest seq: the live world read here."
      : `A version is published at seq ${a.published}. This report reads the live world, which is what a story pinned to ${a.published} gets only if the world has not changed since.`;
  return [
    `# World audit: ${a.world.name}`,
    "",
    `World \`${a.world.id}\`. ${published} Read-only; no model calls.`,
    "",
    "## Headline",
    "",
    `- Characters with a sheet: ${a.counts.withSheet} of ${a.counts.characters} active. Places with a sheet: ${a.counts.placesWithSheet} of ${a.counts.places} active.`,
    `- Of the ${a.mostNamed.length} most-named characters the story creator reads, ${missing.length} lack a sheet or a speech line (listed below).`,
    `- Of the ${a.share.paragraphs} paragraphs the speech lines cite, ${a.share.naming} (${pct(a.share.naming, a.share.paragraphs)}) name the character themselves. The beside check reads those paragraphs and their neighbours, so it runs high wherever this does.`,
    "",
    `**${share}**`,
    "",
    "This share does not show who is speaking: reading the quoted paragraphs is needed to tell the character's own words from anyone else's.",
    "",
    "## What the share can and cannot show",
    "",
    "- It can show whether a speech line rests on paragraphs that contain dialogue. A line whose cited paragraphs are narration only describes a voice the writer has no quoted words to check against.",
    "- It can show whether the character is named in a quoted paragraph or in the one before or after it: a cheap sign that the quoted words are theirs.",
    '- It cannot show that the quoted words are the character\'s own. The name beside a quotation is often the one spoken to ("You are late, Harrow") or spoken about, so it overcounts. A speaker the paragraphs never name is missed, so it undercounts.',
    "- A quoted paragraph that names the character already counts as beside, so where most cited paragraphs name the character (the naming line above), this figure runs close to 100% and says little about whose words they are.",
    "- It cannot judge the speech line itself. The line is a model-written description of how the character talks, and nothing here checks that description.",
    "- Why these checks: no model call is allowed in this audit. Quotation is read with the project's own splitter (`speechSplit`, after `typeset`), and names with the projection's mention table, which `attributeMentions` fills from each entity's name and recorded aliases. Neither judges who is speaking, so each misses the cases listed above.",
    "- The figures describe this book, not the writer.",
    "",
    "## The most-named characters without a sheet or a speech line",
    "",
    ...(missing.length ? missing.map((m) => `- ${cell(m.name)} (${m.mentions} mentions): ${[m.sheet ? "" : "no sheet", m.speech ? "" : "no speech line"].filter(Boolean).join(", ")}`) : ["None."]),
    "",
    "## Speech lines",
    "",
    "| Character | Cited paragraphs | In the book | Naming the character | With quoted speech | Named beside a quotation |",
    "|---|---|---|---|---|---|",
    ...a.speech.map((s) => `| ${cell(s.name)} | ${s.cited} | ${s.inBook} | ${s.naming} | ${s.quoted} | ${s.quoted ? (s.beside ? "yes" : "no") : "no quotation"} |`),
    "",
    "## What the writer is sent",
    "",
    "Voice passages (up to four, from `voicePassageAddresses`):",
    "",
    "| Address | Words | Opens with |",
    "|---|---|---|",
    ...a.voice.map((v) => (v.found ? `| ${v.address} | ${v.words} | ${cell(v.opening)} |` : `| ${v.address} | no text at this address | |`)),
    "",
    a.anchor
      ? `Anchor: ${a.anchor.found} of ${a.anchor.addresses.length} paragraphs found in the book's text, ${a.anchor.words} words, opening "${cell(a.anchor.opening)}". Addresses: ${a.anchor.addresses.join(", ")}. The cadence line is not sent; its numbers feed the narration cap, the larger of the genre's and the book's, unless a chosen author pack sets its own.`
      : "Anchor: none set.",
    "",
    "## Profile and voice lines",
    "",
    "A line reaches the writer only when the voice sheet the chapter writer is given carries it as its own bullet (`voiceProfile`). The story creator is given the whole world material, so a line that stops short of the writer may still reach the planner.",
    "",
    "| Line | From | Reaches the writer |",
    "|---|---|---|",
    ...a.profile.map((p) => `| ${cell(p.line)} | ${p.from} | ${p.reaches ? "yes" : "no"} |`),
    "",
    "## Notes",
    "",
    "- A character or place counts as having a sheet when any sheet line exists for it.",
    "- Character sheets and speech lines reach the writer through the planner's cast, for the people on stage. The cast draws on the 40 most-named characters.",
    "- The most-named list the story creator reads carries names and descriptions only, and the writer never receives it.",
    "- Places reach the writer by name and description, for the 25 most-named places the story creator reads, and only when the chapter's setting names them. For a story begun at a seat, the description is the place's summary line as the book had it by then, or blank.",
    "- Lore rules reach a story only when it was begun with `settings.outputCheck`. The profile table assumes it was.",
    "",
  ].join("\n");
}

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

async function main() {
  lockToLocalDatabase();
  const { values } = parseArgs({ options: { world: { type: "string" } } });
  if (!values.world) throw new Error("--world <id> is required");
  const db = createDb();
  try {
    const audit = await auditReadOnly(db, values.world);
    const dir = path.join(homedir(), ".opencode", "plan", "story-quality", "world-audit");
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${slug(audit.world.name)}-${audit.world.id.slice(0, 8)}.md`);
    writeFileSync(file, renderReport(audit));
    console.log(file);
  } finally {
    await db.destroy();
  }
}

if (process.argv[1]?.endsWith("world-audit.ts")) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
