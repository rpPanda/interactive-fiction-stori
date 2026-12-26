// What a reader may see of a story, in the shape the reading page reads (lib/story.ts): chapters as far as the
// reader has come, whole paragraphs only, the choices as moments of the story, and the ending once the last chapter is
// written. Nothing the protagonist could not know: no plan, no secrets, no unchosen branches, no costs.
import { z } from "zod";
import type { Db } from "@/src/db";
import { FORMS } from "./plan-telling";
import { displayCopy } from "./display-copy";
import { partFields, typeParagraphs, type ActBreak, type PartSpan, type ChapterView, type EndingTone, type EndingView, type Paragraph, type SectionView, type StoryView } from "@/lib/story";
import type { StoryGlance } from "@/lib/books";
import type { Mood } from "@/lib/kit-mood";
import { nameIn } from "@/lib/reading-text";
import { frontispieceFor, type Frontispiece } from "@/src/art/frontispiece";
import { headpiecesFor, partOpeners, type PartOpener } from "@/src/art/headpiece";
import { EPILOGUE_MARK } from "./director";
import { isClosed, loadStoryOperations, type StoredOperation } from "./store";
import { actorOf, readerHiddenTexts } from "./plan";
import { awaitsAct, breakOf } from "./plan-acts";
import { actRow, gaveUp, markOpened, reconcileActs } from "./showrunner/work";
import { replayStory } from "./state";
import { interludeArt } from "./interlude";
import { worldWho, type WhoLine } from "./whos-who";
import { readerWorldAtPin } from "@/src/world/reader-world";

/** The first sentence, not fooled by "Mr." or "Dr.". */
export const firstSentence = (text: string) => text.match(/^[\s\S]*?(?<!\b(?:Mr|Mrs|Ms|Dr|St|Mme|Messrs|Capt|Col|Rev))[.!?](?=\s+[A-Z“"‘']|\s*$)/)?.[0] ?? text;
const isMark = (p: string) => p.replace(/\s/g, "") === EPILOGUE_MARK.replace(/\s/g, "");

export interface ReaderStory extends StoryView {
  /** A chapter the writer could not write: the page shows it as unavailable instead of waiting forever. */
  failed: boolean;
  /** Begun under the old rules: readable as far as it was written, never continued. */
  closed: boolean;
  /** The name the edition is printed for, for the colophon: null if the reader gave none. */
  printedFor: string | null;
  /** Whose choice the next one is: whoever acts in the chapter it leads to (the protagonist, or the second viewpoint of an alternating story); null for a story under the old rules. */
  viewpoint: string | null;
  /** The mood the director picked at story start, which the page applies to its kit through the kit's own variables (lib/kit-mood.ts); absent for a story begun without one. */
  mood?: Mood | null;
  /** The frontispiece of the bound edition, once the story has ended and it has been drawn; the bound page shows it. */
  frontispiece?: Frontispiece | null;
  /** The ending has come and the frontispiece is on its way: the page reads the story again for a while. */
  frontispiecePending?: boolean;
  /** A part page's headpiece picture is on its way: the page keeps reading the story as it does, and sets it when it comes. */
  headpiecePending?: boolean;
  /** Why the budget holds back the writing this story waits for (service.ts pausedBy): set only while it does. */
  blocked?: string;
  /** What the world adds to each person met, by name: only where the view was asked for it (storyView's `world`, the who's who's own read). */
  peopleWorld?: Record<string, WhoLine[]>;
}

/** What the view needs of a story, from its log under either set of rules. */
interface Shape {
  chapter: number;
  chosen: { after: number; action: string }[];
  offered: Record<number, { action: string; label: string; told?: string }[]>;
  ending: { tone: EndingTone; line: string } | null;
  cast: { key?: string; name: string; part: string; worldName?: string | null }[];
  /** Where each act is set and who is on stage in it (cast keys), as the plan has them: for the part-end page's picture, never sent. */
  acts: { place: string; present: string[] }[];
  /** What the protagonist knows from the chapters they have finished, in story order: for each fact the story recorded, the chapter's own words that establish it, trimmed to a sentence boundary. Never the recorder's summary. */
  known: { chapter: number; subject: string; line: string }[];
  target: number;
  printedFor: string | null;
  viewpoint: string | null;
  mood: Mood | null;
  /** The parts of a longer book, in order: each one's name and the chapters it spans. What a part is for stays in the plan. */
  parts: PartSpan[];
  /** Where each part the reader has come to opens, for its headpiece picture. */
  openers: PartOpener[];
  /** For a story planned act by act (from 2, the acts' numbers): the act the story waits on to offer its choices, the act whose plan has landed and whose break the reader is at, and the act whose first chapter this is. All null elsewhere. */
  breaks: { waiting: number | null; atBreak: number | null; opening: number | null };
  /** What the world's part of the who's who is read from: the plan's seat, what it keeps from the reader, and whom the story is with. Never sent to the page. */
  world: { asOf?: string; hidden: string[] };
}

const flat = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const squash = (text: string) => text.replace(/\s+/g, " ").trim();
const grams = (words: string[], n: number) => words.slice(0, Math.max(0, words.length - n + 1)).map((_, i) => words.slice(i, i + n).join(" "));

/** Whether a text repeats what the plan keeps from the reader, as the plan's own spoiler check judges copying: eight words in a row, or the whole of a hidden text shorter than that. */
function repeatsHidden(hidden: string[], text: string) {
  const mine = flat(text).split(" ");
  return hidden.some((h) => {
    const theirs = flat(h).split(" ");
    const n = Math.min(8, theirs.length);
    const copied = new Set(grams(theirs, n));
    return grams(mine, n).some((g) => copied.has(g));
  });
}

/** The longest line a person's entry holds. */
const LINE_MAX = 240;

function displayStory<T>(value: T): T {
  if (typeof value === "string") return displayCopy(value) as T;
  if (Array.isArray(value)) return value.map(displayStory) as T;
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [displayCopy(key), displayStory(item)])) as T;
  }
  return value;
}

/** A quote as a short line: whole sentences from its start, as many as fit, or null when its first sentence alone is too long to trim. */
function lineOf(quote: string): string | null {
  let line = "";
  for (let rest = squash(quote); rest; ) {
    const sentence = firstSentence(rest);
    const next = line ? `${line} ${sentence}` : sentence;
    if (next.length > LINE_MAX) break;
    [line, rest] = [next, rest.slice(sentence.length).trim()];
  }
  return line.length >= 8 ? line : null;
}

function current(ops: StoredOperation[]): Shape {
  const state = replayStory(ops);
  const plan = state.plan!;
  // Only what the protagonist knows, still true, from chapters before the one being read (a chapter's facts are recorded as soon as it is written, while its reader may be midway through it). Never a belief: that is a character's conclusion, not something the story established. What is shown is the chapter's own words behind the fact (storyView checks them against the chapter as read), never the summary a model wrote of them. Never a claim, which is what someone in the story says and not yet what the story has established; one that narration or a second teller has confirmed is shown once the reader has finished the chapter that confirms it, on the words that confirm it.
  const hidden = readerHiddenTexts(plan);
  const known = Object.values(state.facts)
    .filter((f) => f.knownToProtagonist && f.kind !== "belief" && !f.says && f.chapter < state.chapter && (f.confirmed?.chapter ?? 0) < state.chapter && (f.retiredIn === null || f.retiredIn >= state.chapter))
    .sort((a, b) => (a.confirmed?.chapter ?? a.chapter) - (b.confirmed?.chapter ?? b.chapter) || Number(a.id.slice(1)) - Number(b.id.slice(1)))
    .flatMap((f) => {
      const line = lineOf(f.confirmed?.evidence ?? f.quote);
      return line && !repeatsHidden(hidden, line) ? [{ chapter: f.confirmed?.chapter ?? f.chapter, subject: f.subject, line }] : [];
    });
  return {
    chapter: state.chapter,
    chosen: state.chosen,
    offered: state.offered,
    ending: state.ending ? { tone: state.ending, line: plan.endings[state.ending] } : null,
    cast: plan.cast,
    acts: plan.acts,
    known,
    target: plan.acts.length,
    printedFor: state.settings?.printedFor ?? null,
    mood: state.settings?.mood ?? null,
    viewpoint: actorOf(plan.telling, plan.telling?.viewpoints[0].name ?? state.settings?.protagonist.name ?? "", state.chapter + 1) || null,
    parts: (plan.parts ?? []).map(({ title, from, to }) => ({ title, from, to })),
    openers: partOpeners(state),
    breaks: breaksOf(state.plan!, state.chapter, state.ending !== null),
    world: { ...(plan.asOf ? { asOf: plan.asOf } : {}), hidden },
  };
}

/** Where a story planned act by act stands at its chapter: waiting on an act's plan, at a break whose act is planned, or in the first chapter of an act; nowhere for a story with no spine. */
function breaksOf(plan: Parameters<typeof awaitsAct>[0], chapter: number, ended: boolean): Shape["breaks"] {
  const none = { waiting: null, atBreak: null, opening: null };
  const spine = plan.spine;
  if (!spine || ended) return none;
  const waiting = awaitsAct(plan, chapter);
  const at = breakOf(plan, chapter);
  const entering = spine.acts.findIndex((a, i) => i > 0 && a.from === chapter);
  return { waiting: waiting === null ? null : waiting + 1, atBreak: waiting === null && at !== null ? at + 2 : null, opening: entering > 0 ? entering + 1 : null };
}

/** How long a reader has waited, or since when: the start of a stage, as a time. */
const since = (...times: (Date | null | undefined)[]): string => (times.find((t) => t) ?? new Date()).toISOString();

type LegacyAction = { key: string; after: number; accuses: string | null; effects: { clues: string[]; danger: number } };
type LegacyPlan = {
  cast: { name: string; part: string }[];
  acts: unknown[];
  actions: LegacyAction[];
  clues: { key: string; pointsTo: string }[];
  secrets: { culprit: string };
  proofNeeded: number;
  dangerLimit: number;
  endings: Record<string, string>;
};
/** The old rules' five endings, read as the tones they amount to. */
const LEGACY_TONE: Record<string, EndingTone> = { solved: "hopeful", unproven: "bittersweet", escaped: "bittersweet", wrong: "dark", caught: "dark" };

/**
 * A story begun under the old rules, read from its log as it was accepted, without judging it again: its chapters, the
 * choices made, and the ending the old rules gave, if it reached one. Nothing is offered.
 */
function legacy(ops: StoredOperation[]): Shape {
  const bodies = ops.map((o) => o.body as { kind: string } & Record<string, unknown>);
  const plan = bodies.find((b) => b.kind === "story.start")!.plan as LegacyPlan;
  const chosen = bodies.filter((b) => b.kind === "choice.make").map((b) => ({ after: b.after as number, action: b.action as string }));
  const offered = Object.fromEntries(bodies.filter((b) => b.kind === "choice.offer").map((b) => [b.after as number, b.choices as Shape["offered"][number]]));
  const opened = bodies.filter((b) => b.kind === "chapter.open").map((b) => b.number as number);
  const taken = chosen.map((c) => plan.actions.find((a) => a.key === c.action)!);
  const clues = new Set(taken.flatMap((a) => a.effects.clues));
  const danger = taken.reduce((n, a) => n + a.effects.danger, 0);
  const last = taken.at(-1);
  let kind: string | null = null;
  if (last && danger >= plan.dangerLimit) kind = "caught";
  else if (last && last.after >= 2) {
    const proof = plan.clues.filter((c) => clues.has(c.key) && c.pointsTo !== "false-suspect").length;
    kind = last.accuses === null ? "escaped" : last.accuses !== plan.secrets.culprit ? "wrong" : proof >= plan.proofNeeded ? "solved" : "unproven";
  }
  return {
    chapter: Math.max(1 + chosen.length, ...opened),
    chosen,
    offered,
    ending: kind ? { tone: LEGACY_TONE[kind], line: plan.endings[kind] } : null,
    cast: plan.cast,
    acts: [],
    known: [],
    target: plan.acts.length,
    printedFor: null,
    viewpoint: null,
    mood: null,
    parts: [],
    openers: [],
    breaks: { waiting: null, atBreak: null, opening: null },
    world: { hidden: [] },
  };
}

/** What the page needs of a chapter's brief: the form of each section and the part the chapter belongs to. Anything else in the brief is never read here. */
const BriefForPage = z.object({
  sections: z.array(z.object({ telling: z.object({ form: z.enum(FORMS) }) })).optional(),
  part: z.object({ number: z.number().int().positive() }).optional(),
});

/** A chapter's stored paragraphs as the page sets them (lib/story.ts, typeParagraphs), the form of each section from the brief where it has one. */
export function setParagraphs(stored: string[], number: number, forms: SectionView["form"][] = [], prefix = ""): { paragraphs: Paragraph[]; sections?: SectionView[] } {
  return typeParagraphs(stored.map((text, i): Paragraph => ({ id: `${number}.${prefix}${i + 1}`, text })), forms);
}

/** What the view reads of a story's log: under the old rules as it was accepted, otherwise as it is replayed. */
const shapeOf = (ops: StoredOperation[]): Shape => (isClosed(ops) ? legacy(ops) : current(ops));

/**
 * The chapters the reader has come to, in order, from the chapter rows written so far: each on the branch the reader took into
 * it, stopping at the first chapter with no row. Each says whether it is the last of an ended story and which choice the reader
 * made after it. storyView and storyGlance both read the story this way.
 */
function reachedChapters<R extends { number: number; branch: string }>(state: Shape, rows: R[]) {
  const branches = ["", ...state.chosen.map((c) => c.action)];
  const reached = [];
  for (let number = 1; number <= state.chapter; number++) {
    const row = rows.find((r) => r.number === number && r.branch === branches[number - 1]);
    if (!row) break;
    const offered = state.offered[number] ?? [];
    const made = state.chosen.find((c) => c.after === number);
    reached.push({ number, row, last: number === state.chapter && state.ending !== null, madeChoice: made ? offered.find((c) => c.action === made.action) : undefined });
  }
  return reached;
}

/**
 * The story as its reader may see it, or null if there is no such story. With `world`, the people met also carry what the
 * world adds to them (peopleWorld, src/story/whos-who.ts): asked for by the who's who alone, since the poll does not need it.
 */
export async function storyView(db: Db, storyId: string, { world = false, passive = false }: { world?: boolean; passive?: boolean } = {}): Promise<ReaderStory | null> {
  const story = await db.selectFrom("story").select(["id", "world_id", "world_seq", "read_world_id", "read_world_ops"]).where("id", "=", storyId).executeTakeFirst();
  if (!story) return null;
  const ops = await loadStoryOperations(db, storyId);
  const closed = isClosed(ops);
  const state = shapeOf(ops);
  const rows = await db
    .selectFrom("story_chapter")
    .select(["number", "branch", "title", "paragraphs", "complete", "error", "brief"])
    .where("story_id", "=", storyId)
    .where("number", "<=", state.chapter)
    .execute();
  const planned = new Set(
    (await db.selectFrom("story_chapter").select(["number", "branch"]).where("story_id", "=", storyId).execute()).map((r) => `${r.number}/${r.branch}`),
  );

  const art = passive ? { shown: {} as Awaited<ReturnType<typeof headpiecesFor>>["shown"], pending: false } : await headpiecesFor(db, storyId, state.openers);
  let ending: EndingView | null = null;
  let failed = false;
  let actBreak: ActBreak | null = null;
  const chapters: ChapterView[] = [];
  for (const { number, row, last, madeChoice } of reachedChapters(state, rows)) {
    failed ||= Boolean(row.error);
    let texts = row.paragraphs as string[];
    let epilogue: string[] = [];
    // A closed story's unfinished last chapter is shown whole, epilogue and all: it will never be completed.
    if (last && (row.complete || !closed)) {
      const mark = texts.findIndex(isMark);
      if (mark >= 0) [texts, epilogue] = [texts.slice(0, mark), texts.slice(mark + 1)];
    }
    // The marks of a chapter told in sections or forms go to the page typed, to be set as print (the reading page); the form of each section comes from the brief.
    const brief = BriefForPage.safeParse(row.brief);
    const body = setParagraphs(texts, number, brief.success ? (brief.data.sections ?? []).map((s) => s.telling.form) : []);
    const after = setParagraphs(epilogue, number, [], "e");
    const offered = state.offered[number] ?? [];
    chapters.push({
      number,
      title: row.title,
      last,
      paragraphs: body.paragraphs,
      ...(body.sections ? { sections: body.sections } : {}),
      ...(brief.success && brief.data.part ? { part: brief.data.part.number } : {}),
      ...partFields(state.parts, number),
      ...(art.shown[number] ? { headpiece: art.shown[number] } : {}),
      complete: row.complete,
      // Choices show once the chapter is written and every chapter behind them is planned; a closed story offers none.
      choices: !closed && row.complete && offered.every((c) => planned.has(`${number + 1}/${c.action}`)) ? offered.map((c) => ({ id: c.action, label: c.label })) : [],
      chosen: madeChoice ? { id: madeChoice.action, told: madeChoice.told ?? madeChoice.label } : null,
    });
    if (last && row.complete) {
      ending = { tone: state.ending!.tone, line: firstSentence(state.ending!.line), epilogue: after.paragraphs, ...(after.sections ? { sections: after.sections } : {}) };
    }
  }

  // A longer story planned act by act: the wait at an act break, in two honest stages, and the times the gates script reads.
  const here = chapters.at(-1);
  const { waiting, atBreak: landed, opening } = state.breaks;
  if (here && !closed) {
    const awaited = waiting ?? landed;
    // An act whose plan is in the log is done, whatever its row was left as (a run that died between the two): never read as given up on.
    if (!passive && (landed !== null || opening !== null)) await reconcileActs(db, storyId);
    const row = awaited !== null ? await actRow(db, storyId, awaited) : null;
    if (gaveUp(row)) failed = true;
    else if (waiting !== null && here.complete) actBreak = { stage: "planning", since: since(row?.started_at, row?.queued_at) };
    else if (landed !== null && here.complete && here.choices.length === 0) actBreak = { stage: "writing", since: since(row?.planned_at, row?.started_at) };
    else if (opening !== null) {
      const opened = await actRow(db, storyId, opening);
      if (here.paragraphs.length === 0) actBreak = { stage: "writing", since: since(opened?.chosen_at, opened?.planned_at) };
      else if (!passive && opened && !opened.opened_at) await markOpened(db, storyId, opening);
    }
  }

  // Only people the reader has met: those the prose on the page has named, by their full name or by a surname no one else in the cast shares.
  const shown = [...chapters.flatMap((c) => c.paragraphs), ...(ending?.epilogue ?? [])].map((p) => p.text).join("\n");
  const people = Object.fromEntries(state.cast.filter((c) => metIn(shown, c, state.cast)).map((c) => [c.name, c.part]));
  const finished = chapters.filter((c) => c.complete && c.number < state.chapter);
  const bound = ending && !passive ? await frontispieceFor(db, storyId) : null;
  const known = knownOf(state, finished);
  // Where a part has ended, the reader has chosen and the next chapter is not in the book yet: the part-end page's one picture.
  const last = chapters.at(-1);
  const act = state.acts[(last?.number ?? 0) - 1];
  const atBreak = !closed && last && last.endsPart && last.chosen && !last.last;
  const interlude = !passive && atBreak && act
    ? await interludeArt(db, storyId, {
        headpiece: art.shown[state.chapter],
        place: act.place,
        present: act.present.flatMap((key) => state.cast.filter((c) => c.key === key).map((c) => ({ name: c.name, part: c.part }))),
        met: known.met,
      })
    : null;
  // The world's words are for a story that pinned a version of its world, and are read without failing the page.
  const reads = world && !closed && story.world_seq !== null ? await worldOf(db, story, state, known.met) : undefined;
  return displayStory({
    target: state.target,
    chapters,
    ending,
    people,
    peopleKnown: known.lines,
    peopleKnownIn: known.chapters,
    ...(interlude ? { interludeArt: interlude } : {}),
    ...(reads ? { peopleWorld: reads } : {}),
    failed,
    closed,
    printedFor: state.printedFor,
    viewpoint: state.viewpoint && displayCopy(state.viewpoint) !== state.viewpoint ? null : state.viewpoint,
    mood: state.mood,
    frontispiece: bound?.shown ?? null,
    ...(bound?.pending ? { frontispiecePending: true } : {}),
    ...(art.pending ? { headpiecePending: true } : {}),
    ...(actBreak ? { actBreak } : {}),
  });
}

/**
 * What Your books reads of a story: the same target, chapters (complete, and the choice made after each) and ending line as
 * storyView gives, and none of the text, pictures or world. Writes nothing.
 */
export async function storyGlance(db: Db, storyId: string): Promise<StoryGlance | null> {
  const story = await db.selectFrom("story").select("id").where("id", "=", storyId).executeTakeFirst();
  if (!story) return null;
  const ops = await loadStoryOperations(db, storyId);
  const state = shapeOf(ops);
  const rows = await db.selectFrom("story_chapter").select(["number", "branch", "complete"]).where("story_id", "=", storyId).where("number", "<=", state.chapter).execute();
  const reached = reachedChapters(state, rows);
  const ended = reached.find((c) => c.last && c.row.complete);
  return displayStory({
    target: state.target,
    chapters: reached.map(({ number, row, madeChoice }) => ({ number, complete: row.complete, chosen: madeChoice ? { id: madeChoice.action } : null })),
    ending: ended ? { line: firstSentence(state.ending!.line) } : null,
  });
}

type Cast = Shape["cast"][number];
const lastWord = (name: string) => name.split(" ").at(-1)!;

/** Whether a prose names this person: by their full name, or by a surname no one else in the cast shares (a shared one names no one in particular). */
function metIn(prose: string, who: Cast, cast: Cast[]) {
  if (nameIn(prose, who.name)) return true;
  const shared = cast.some((o) => o !== who && [o.name, o.worldName].some((n) => n && lastWord(n) === lastWord(who.name)));
  return !shared && nameIn(prose, lastWord(who.name));
}

/** The most lines a person's entry holds: the latest, which a status that changed has put last. */
export const WHO_LINES = 8;
const TITLES = new Set(["mr", "mrs", "ms", "miss", "dr", "sir", "lady", "lord", "inspector", "captain", "mme", "st", "rev", "col"]);
const tokens = (text: string): string[] => text.toLowerCase().match(/\p{L}+/gu) ?? [];

/** The one person a fact's subject names: by full name, or by words of it ("Tench", "Mrs Tench"); none when it names no one or could be several. */
function personOf(subject: string, names: string[]): string | null {
  const exact = names.filter((n) => n === subject);
  if (exact.length) return exact.length === 1 ? exact[0] : null;
  const words = tokens(subject).filter((w) => !TITLES.has(w));
  const hits = words.length ? names.filter((n) => words.every((w) => tokens(n).includes(w))) : [];
  return hits.length === 1 ? hits[0] : null;
}

/**
 * What the protagonist knows of each person met, as the story's own words: only lines found verbatim in the chapter the
 * fact was recorded from, which the reader has finished, on the route they took (a model's summary of the story is not
 * evidence of it, and is never shown); only people those chapters have named; and no line that names anyone they have not.
 * A subject is read against the whole cast, so one who is not met is never taken for one who is, and one who could be
 * two people is withheld.
 */
function knownOf(state: Shape, finished: ChapterView[]): { lines: Record<string, string[]>; chapters: Record<string, Record<string, number>>; met: string[] } {
  const prose = new Map(finished.map((c) => [c.number, squash(c.paragraphs.map((p) => p.text).join("\n"))]));
  const all = [...prose.values()].join("\n");
  const met = new Set(state.cast.filter((c) => metIn(all, c, state.cast)).map((c) => c.name));
  const namesOf = (c: Cast) => [c.name, c.worldName ?? ""].filter(Boolean);
  const unmet = state.cast.filter((c) => !met.has(c.name)).flatMap(namesOf);
  // A line names the met by their full names freely; what is left of it must name none of the unmet, not even by a surname they share.
  const metNames = state.cast.filter((c) => met.has(c.name)).flatMap(namesOf).sort((a, b) => b.length - a.length);
  const remainder = (text: string) => metNames.reduce((rest, n) => rest.replaceAll(n, " "), text);
  const by = new Map<string, { line: string; chapter: number }[]>();
  for (const f of state.known) {
    if (!prose.get(f.chapter)?.includes(f.line)) continue;
    const rest = remainder(f.line);
    if (unmet.some((n) => nameIn(rest, n) || nameIn(rest, lastWord(n)))) continue;
    const who = personOf(f.subject, state.cast.map((c) => c.name));
    if (!who || !met.has(who)) continue;
    const lines = by.get(who) ?? [];
    if (!lines.some((l) => l.line === f.line)) by.set(who, [...lines, { line: f.line, chapter: f.chapter }]);
  }
  const kept = [...by].map(([who, lines]) => [who, lines.slice(-WHO_LINES)] as const);
  return {
    lines: Object.fromEntries(kept.map(([who, lines]) => [who, lines.map((l) => l.line)])),
    chapters: Object.fromEntries(kept.map(([who, lines]) => [who, Object.fromEntries(lines.map((l) => [l.line, l.chapter]))])),
    met: [...met],
  };
}

/** What the world adds to the people met, from the version of the world the story pinned and the reader's world as it stood when it began; none if the world cannot be read. */
async function worldOf(db: Db, story: { world_id: string; world_seq: string | number | null; read_world_id: string | null; read_world_ops: string | number | null }, state: Shape, met: string[]) {
  try {
    const seq = Number(story.world_seq);
    // A reader's world is read only where it was pinned with the story, and as it stood then: what the story's own chronicle adds later is not there.
    const own = story.read_world_ops === null ? null : await readerWorldAtPin(db, story.read_world_id, story.world_id, seq);
    return await worldWho(db, {
      worldId: story.world_id,
      seq,
      asOf: state.world.asOf,
      readerWorld: own ? { id: own, ops: Number(story.read_world_ops) } : null,
      viewpoint: state.viewpoint,
      cast: state.cast.map((c) => ({ name: c.name, worldName: c.worldName ?? null })),
      met,
      blocked: (text) => repeatsHidden(state.world.hidden, text),
    });
  } catch {
    return undefined;
  }
}
