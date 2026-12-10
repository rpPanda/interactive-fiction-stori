// What a section's teller could know of the story so far (plan/book-engine/c-author-and-narrator.md, C4): the story's
// facts, filtered by how the teller knows. The protagonist knows what the story has shown them; a frame voice, what the
// reader has been shown; anyone else, only what is about them, held or said by them, or reaches them by the way they
// know it (told by someone, read in a document). The writer is told to draw on these and on the section's own items.
import { sameName, type Teller } from "@/src/story/plan-telling";
import { currentFacts, type Fact, type StoryState } from "@/src/story/state";
import { factLine } from "@/src/story/memory/recall";

const STOP = new Set(["the", "and", "that", "with", "from", "this", "were", "them", "their", "there", "into", "about", "paper", "papers", "letter", "diary", "notes", "statement", "account", "written"]);
const wordsOf = (text: string) => (text.toLowerCase().match(/\p{L}{4,}/gu) ?? []).filter((w) => !STOP.has(w));

const about = (f: Fact, who: string) => sameName(f.subject, who) || (f.holder !== null && sameName(f.holder, who)) || (!!f.says && sameName(f.says, who));

/** The facts true now that this teller could know, most important and latest first. */
export function knownTo(state: StoryState, teller: Teller, protagonist: string): (Fact & { chapter: number })[] {
  const facts = currentFacts(state).filter((f) => f.knownToProtagonist);
  const picked = (() => {
    if (teller.kind === "protagonist" || teller.howTheyKnow === "omniscient") return facts;
    const self = teller.name ?? "";
    const own = facts.filter((f) => about(f, self));
    if (teller.howTheyKnow === "told-by" && teller.source) {
      const source = teller.source;
      // What the source told them is what the source knows: about them or said by them.
      return [...own, ...facts.filter((f) => !own.includes(f) && (sameName(source, protagonist) ? f.says === null || f.says === undefined : about(f, source)))];
    }
    if (teller.howTheyKnow === "read" && teller.source) {
      const have = new Set(wordsOf(teller.source));
      return [...own, ...facts.filter((f) => !own.includes(f) && wordsOf(`${f.text} ${f.quote}`).some((w) => have.has(w)))];
    }
    return own;
  })();
  return picked.sort((a, b) => b.importance - a.importance || b.chapter - a.chapter);
}

/** How many lines of the record a section's voice sheet carries for its teller. */
export const KNOWN_LINES = 6;

/** The lines for a section: what its teller can draw on from the story's record, besides the brief's own items. */
export const knowledgeLines = (state: StoryState, teller: Teller, protagonist: string): string[] =>
  knownTo(state, teller, protagonist)
    .slice(0, KNOWN_LINES)
    .map((f) => `Chapter ${f.chapter}: ${factLine(f)}`);
