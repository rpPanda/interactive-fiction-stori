// What a reader may see of a story, in the shape the reading page reads (lib/story.ts): chapters as far as the
// reader has come, whole paragraphs only, choices with their risks, and the ending once the last chapter is written.
// Nothing the protagonist could not know: no plan, no secrets, no unchosen branches.
import type { Db } from "@/src/db";
import type { ChapterView, EndingView, Paragraph, StoryView } from "@/lib/story";
import { EPILOGUE_MARK } from "./director";
import { loadStory } from "./store";

/** The first sentence, not fooled by "Mr." or "Dr.". */
const firstSentence = (text: string) => text.match(/^[\s\S]*?(?<!\b(?:Mr|Mrs|Ms|Dr|St|Mme|Messrs|Capt|Col|Rev))[.!?](?=\s+[A-Z“"‘']|\s*$)/)?.[0] ?? text;
const isMark = (p: string) => p.replace(/\s/g, "") === EPILOGUE_MARK.replace(/\s/g, "");

export interface ReaderStory extends StoryView {
  /** A chapter the writer could not write: the page shows it as unavailable instead of waiting forever. */
  failed: boolean;
}

export async function storyView(db: Db, storyId: string): Promise<ReaderStory | null> {
  const story = await db.selectFrom("story").select("id").where("id", "=", storyId).executeTakeFirst();
  if (!story) return null;
  const state = await loadStory(db, storyId);
  const plan = state.plan!;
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
    if (last) {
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
      // Choices show once the chapter is written and every chapter behind them is planned.
      choices: row.complete && offered.every((c) => planned.has(`${number + 1}/${c.action}`)) ? offered.map((c) => ({ id: c.action, label: c.label, risk: c.risk })) : [],
      chosen: madeChoice ? { id: madeChoice.action, told: madeChoice.told ?? madeChoice.label, changed: madeChoice.changed ?? madeChoice.risk } : null,
    });
    if (last && row.complete) {
      ending = {
        outcome: state.ending === "solved" ? "won" : "lost",
        line: firstSentence(plan.endings[state.ending!]),
        epilogue: epilogue.map((t, i) => para(t, i, "e")),
      };
    }
  }

  // Only people the reader has met: those the prose on the page has named, by their surname or full name.
  const shown = [...chapters.flatMap((c) => c.paragraphs), ...(ending?.epilogue ?? [])].map((p) => p.text).join("\n");
  const word = (w: string) => new RegExp(`(^|[^\\p{L}])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}])`, "u");
  const named = (name: string) => word(name).test(shown) || word(name.split(" ").at(-1)!).test(shown);
  const people = Object.fromEntries(plan.cast.filter((c) => named(c.name)).map((c) => [c.name, c.part]));
  return { target: plan.acts.length, chapters, ending, people, failed };
}
