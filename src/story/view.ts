// What a reader may see of a story, in the shape the reading page reads (lib/story.ts): chapters as far as the
// reader has come, whole paragraphs only, the choices as moments of the story, and the ending once the last chapter is
// written. Nothing the protagonist could not know: no plan, no secrets, no unchosen branches, no costs.
import type { Db } from "@/src/db";
import type { ChapterView, EndingTone, EndingView, Paragraph, StoryView } from "@/lib/story";
import { EPILOGUE_MARK } from "./director";
import { isClosed, loadStoryOperations, type StoredOperation } from "./store";
import { actorOf } from "./plan";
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
  cast: { name: string; part: string }[];
  target: number;
  printedFor: string | null;
  viewpoint: string | null;
}

function current(ops: StoredOperation[]): Shape {
  const state = replayStory(ops);
  const plan = state.plan!;
  return {
    chapter: state.chapter,
    chosen: state.chosen,
    offered: state.offered,
    ending: state.ending ? { tone: state.ending, line: plan.endings[state.ending] } : null,
    cast: plan.cast,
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

  // Only people the reader has met: those the prose on the page has named, by their surname or full name.
  const shown = [...chapters.flatMap((c) => c.paragraphs), ...(ending?.epilogue ?? [])].map((p) => p.text).join("\n");
  const word = (w: string) => new RegExp(`(^|[^\\p{L}])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}])`, "u");
  const named = (name: string) => word(name).test(shown) || word(name.split(" ").at(-1)!).test(shown);
  const people = Object.fromEntries(state.cast.filter((c) => named(c.name)).map((c) => [c.name, c.part]));
  return { target: state.target, chapters, ending, people, failed, closed, printedFor: state.printedFor, viewpoint: state.viewpoint };
}
