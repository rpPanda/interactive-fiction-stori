// What a reader may see of a story, in the shape the reading page reads (lib/story.ts): chapters as far as the
// reader has come, whole paragraphs only, the choices as moments of the story, and the ending once the last chapter is
// written. Nothing the protagonist could not know: no plan, no secrets, no unchosen branches, no costs.
import type { Db } from "@/src/db";
import type { ChapterView, EndingTone, EndingView, Paragraph, StoryView } from "@/lib/story";
import { nameIn } from "@/lib/reading-text";
import { EPILOGUE_MARK } from "./director";
import { repeatsSecret } from "./headless";
import { isClosed, loadStoryOperations, type StoredOperation } from "./store";
import { actorOf, type StoryPlan } from "./plan";
import { replayStory } from "./state";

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
}

/** What the view needs of a story, from its log under either set of rules. */
interface Shape {
  chapter: number;
  chosen: { after: number; action: string }[];
  offered: Record<number, { action: string; label: string; told?: string }[]>;
  ending: { tone: EndingTone; line: string } | null;
  cast: { name: string; part: string; worldName?: string | null }[];
  /** What the protagonist knows from the chapters they have finished, as the story recorded it, in story order, each with the chapter's own words that establish it. */
  known: { chapter: number; subject: string; text: string; quote: string }[];
  target: number;
  printedFor: string | null;
  viewpoint: string | null;
}

const flat = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** Text that repeats what the plan keeps from the reader: a secret, a reveal's meaning or an outcome's line (as the plan's own check judges it), or what an action costs. */
const repeatsHidden = (plan: StoryPlan, text: string) =>
  repeatsSecret(plan, text) || plan.actions.some((a) => a.effects.cost && flat(text).includes(flat(a.effects.cost)));

function current(ops: StoredOperation[]): Shape {
  const state = replayStory(ops);
  const plan = state.plan!;
  // Only what the protagonist knows, still true, from chapters before the one being read (a chapter's facts are recorded as soon as it is written, while its reader may be midway through it), and backed by the chapter's own words (checked in storyView against the chapter as read). Never a belief: that is a character's conclusion, not something the story established.
  const known = Object.values(state.facts)
    .filter((f) => f.knownToProtagonist && f.kind !== "belief" && f.quote && f.chapter < state.chapter && (f.retiredIn === null || f.retiredIn >= state.chapter) && !repeatsHidden(plan, f.text))
    .sort((a, b) => a.chapter - b.chapter || Number(a.id.slice(1)) - Number(b.id.slice(1)));
  return {
    chapter: state.chapter,
    chosen: state.chosen,
    offered: state.offered,
    ending: state.ending ? { tone: state.ending, line: plan.endings[state.ending] } : null,
    cast: plan.cast,
    known: known.map((f) => ({ chapter: f.chapter, subject: f.subject, text: f.text, quote: f.quote })),
    target: plan.acts.length,
    printedFor: state.settings?.printedFor ?? null,
    viewpoint: actorOf(plan.telling, plan.telling?.viewpoints[0].name ?? state.settings?.protagonist.name ?? "", state.chapter + 1) || null,
  };
}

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
    known: [],
    target: plan.acts.length,
    printedFor: null,
    viewpoint: null,
  };
}

/** The story as its reader may see it, or null if there is no such story. */
export async function storyView(db: Db, storyId: string): Promise<ReaderStory | null> {
  const story = await db.selectFrom("story").select("id").where("id", "=", storyId).executeTakeFirst();
  if (!story) return null;
  const ops = await loadStoryOperations(db, storyId);
  const closed = isClosed(ops);
  const state = closed ? legacy(ops) : current(ops);
  const rows = await db
    .selectFrom("story_chapter")
    .select(["number", "branch", "title", "paragraphs", "complete", "error"])
    .where("story_id", "=", storyId)
    .where("number", "<=", state.chapter)
    .execute();
  const branches = ["", ...state.chosen.map((c) => c.action)];
  const planned = new Set(
    (await db.selectFrom("story_chapter").select(["number", "branch"]).where("story_id", "=", storyId).execute()).map((r) => `${r.number}/${r.branch}`),
  );

  let ending: EndingView | null = null;
  let failed = false;
  const chapters: ChapterView[] = [];
  for (let number = 1; number <= state.chapter; number++) {
    const row = rows.find((r) => r.number === number && r.branch === branches[number - 1]);
    if (!row) break;
    failed ||= Boolean(row.error);
    const last = number === state.chapter && state.ending !== null;
    let texts = row.paragraphs as string[];
    let epilogue: string[] = [];
    // A closed story's unfinished last chapter is shown whole, epilogue and all: it will never be completed.
    if (last && (row.complete || !closed)) {
      const mark = texts.findIndex(isMark);
      if (mark >= 0) [texts, epilogue] = [texts.slice(0, mark), texts.slice(mark + 1)];
    }
    const para = (text: string, i: number, prefix = ""): Paragraph => ({ id: `${number}.${prefix}${i + 1}`, text });
    const offered = state.offered[number] ?? [];
    const made = state.chosen.find((c) => c.after === number);
    const madeChoice = made ? offered.find((c) => c.action === made.action) : undefined;
    chapters.push({
      number,
      title: row.title,
      last,
      paragraphs: texts.map((t, i) => para(t, i)),
      complete: row.complete,
      // Choices show once the chapter is written and every chapter behind them is planned; a closed story offers none.
      choices: !closed && row.complete && offered.every((c) => planned.has(`${number + 1}/${c.action}`)) ? offered.map((c) => ({ id: c.action, label: c.label })) : [],
      chosen: madeChoice ? { id: madeChoice.action, told: madeChoice.told ?? madeChoice.label } : null,
    });
    if (last && row.complete) {
      ending = { tone: state.ending!.tone, line: firstSentence(state.ending!.line), epilogue: epilogue.map((t, i) => para(t, i, "e")) };
    }
  }

  // Only people the reader has met: those the prose on the page has named, by their full name or by a surname no one else in the cast shares.
  const shown = [...chapters.flatMap((c) => c.paragraphs), ...(ending?.epilogue ?? [])].map((p) => p.text).join("\n");
  const people = Object.fromEntries(state.cast.filter((c) => metIn(shown, c, state.cast)).map((c) => [c.name, c.part]));
  const finished = chapters.filter((c) => c.complete && c.number < state.chapter);
  return { target: state.target, chapters, ending, people, peopleKnown: knownOf(state, finished), failed, closed, printedFor: state.printedFor, viewpoint: state.viewpoint };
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
const squash = (text: string) => text.replace(/\s+/g, " ").trim();

/** The one person a fact's subject names: by full name, or by words of it ("Tench", "Mrs Tench"); none when it names no one or could be several. */
function personOf(subject: string, names: string[]): string | null {
  const exact = names.filter((n) => n === subject);
  if (exact.length) return exact.length === 1 ? exact[0] : null;
  const words = tokens(subject).filter((w) => !TITLES.has(w));
  const hits = words.length ? names.filter((n) => words.every((w) => tokens(n).includes(w))) : [];
  return hits.length === 1 ? hits[0] : null;
}

/**
 * What the protagonist knows of each person met, as short lines: only facts whose own words are in a chapter the reader
 * has finished, on the route they took (a model's summary of the story is not evidence of it); only people those
 * chapters have named; and no line that names anyone they have not. A subject is read against the whole cast, so one who
 * is not met is never taken for one who is, and one who could be two people is withheld.
 */
function knownOf(state: Shape, finished: ChapterView[]): Record<string, string[]> {
  const prose = new Map(finished.map((c) => [c.number, squash(c.paragraphs.map((p) => p.text).join("\n"))]));
  const all = [...prose.values()].join("\n");
  const met = new Set(state.cast.filter((c) => metIn(all, c, state.cast)).map((c) => c.name));
  const namesOf = (c: Cast) => [c.name, c.worldName ?? ""].filter(Boolean);
  const unmet = state.cast.filter((c) => !met.has(c.name)).flatMap(namesOf);
  // A line names the met by their full names freely; what is left of it must name none of the unmet, not even by a surname they share.
  const metNames = state.cast.filter((c) => met.has(c.name)).flatMap(namesOf).sort((a, b) => b.length - a.length);
  const remainder = (text: string) => metNames.reduce((rest, n) => rest.replaceAll(n, " "), text);
  const by = new Map<string, string[]>();
  for (const f of state.known) {
    const quote = squash(f.quote);
    if (quote.length < 8 || !prose.get(f.chapter)?.includes(quote)) continue;
    const rest = remainder(f.text);
    if (unmet.some((n) => nameIn(rest, n) || nameIn(rest, lastWord(n)))) continue;
    const who = personOf(f.subject, state.cast.map((c) => c.name));
    if (!who || !met.has(who)) continue;
    const lines = by.get(who) ?? [];
    if (!lines.includes(f.text)) by.set(who, [...lines, f.text]);
  }
  return Object.fromEntries([...by].map(([who, lines]) => [who, lines.slice(-WHO_LINES)]));
}
