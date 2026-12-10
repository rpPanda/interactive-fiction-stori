// What a planner writes of how a story is told, beyond its mode (plan/book-engine/c-author-and-narrator.md, C2, C4 and C5):
// chapters told in sections by different tellers and forms, what a teller gets wrong, and what happened out of someone's
// hearing. A planner is asked for it only in the variant of its prompt that asks (story.plan version 11, story.plan.<genre>
// version 3); every other request is the prompt it always was. The form here is the planner's: every field required, none
// left out, "none" an empty list; tellingsFrom turns it into the plan's own (plan-telling.ts), plannedTellingsOf back.
import { z } from "zod";
import { listPacks } from "@/src/packs";
import type { GenrePack } from "@/src/packs/schema";
import type { ChapterTelling, CoverRef, StoryPlan, TellingProfile } from "./plan";
import { DocumentSource, FORMS, HOW_THEY_KNOW, Mark, Misreading, TELLER_KINDS, WORLD_VOICE } from "./plan-telling";
import { key, line } from "./plan-parts";

const authorId = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/);

/** What a section lands, as the planner writes it: the action's outcome, a beat by its place (from 0) in the chapter's beats, or a reveal by its key. */
const CoverOut = z.object({ kind: z.enum(["outcome", "beat", "reveal"]), index: z.number().int().min(0).max(30).nullable(), reveal: key.nullable(), action: key.nullable() });
type CoverOut = z.infer<typeof CoverOut>;

const SectionOut = z.object({
  teller: z.object({
    kind: z.enum(TELLER_KINDS),
    name: z.string().trim().min(1).max(80).nullable(),
    howTheyKnow: z.enum(HOW_THEY_KNOW),
    source: z.string().trim().min(1).max(120).nullable(),
  }),
  form: z.enum(FORMS),
  /** First or third; the second person is the reader's to choose and not a section's. */
  person: z.enum(["first", "third"]),
  vantage: z.enum(["immediate", "retrospective"]),
  reliability: z.enum(["reliable", "partial", "unreliable"]),
  /** An author pack this section is written in, when its teller writes it in their own hand; null for the story's own. */
  author: authorId.nullable(),
  /** A line on the hand it is written in ("plain and hurried, in pencil"); null where there is none. */
  hand: line.nullable(),
  covers: z.array(CoverOut).min(1).max(12),
  mark: Mark,
  /** Lines a retrospective teller may foreshadow in, and no others. */
  foreshadow: z.array(line).max(3),
});

const ChapterOut = z.object({
  chapter: z.number().int().min(1).max(24),
  sections: z.array(SectionOut).min(2).max(8),
  /** What happened where only some people could know it: only those (cast keys, or "protagonist") may be told of it by a teller who was there or who was told. */
  closed: z.array(z.object({ item: CoverOut, knownTo: z.array(z.string()).min(1) })).max(6),
});

/** Papers a section may be read from: what each holds, and the event on a route that brings it to hand. */
const DocumentOut = z.object({
  key,
  author: key.nullable(),
  authorSource: key.nullable(),
  title: z.string().trim().min(1).max(80),
  holds: z.array(z.object({ chapter: z.number().int().min(1).max(24), item: CoverOut })).min(1).max(16),
  obtainedBy: DocumentSource,
});

/** How the story is told where it is not simply as its telling says: empty lists when nothing is. */
export const PlannedTellings = z.object({
  chapters: z.array(ChapterOut).max(6),
  misreadings: z.array(Misreading).max(6),
  documents: z.array(DocumentOut).max(4),
});
export type PlannedTellings = z.infer<typeof PlannedTellings>;

/** The words a planner is given for the telling it may write: the pack's limits and favoured switches, and what each field means. */
export function tellingsRule(pack: Pick<GenrePack, "label" | "telling">): string {
  const { maxSections, minSectionWords, switches } = pack.telling;
  const authors = listPacks("author").filter((p) => p.source === "pack").map((p) => p.id);
  return `- tellings and misreadings: a chapter may change teller, form or author inside itself, in sections, where the story is better for it (${pack.label.toLowerCase()}: ${switches.length ? `the favoured switches are ${switches.join(", ")}` : "no switch is favoured"}). Leave both lists empty unless a switch earns its place; most plans have none, and a plan that uses sections uses them in one or two chapters at most. A chapter has two to ${maxSections} sections, each long enough for at least ${minSectionWords} words, and a section's teller differs from the one before it in teller, form, author, person or tense.
  - chapters: for each chapter told in sections, its number and its sections in order. A section's teller is { kind, name, howTheyKnow, source }: kind is protagonist (the reader's character; name null), cast (a cast member), third-party (a cast member outside the plot: no role, not a suspect, who never chooses what happens), chronicler (a cast member writing it up afterwards, with the same standing) or frame (an outside voice presenting the material; name null). Names are exactly as in the cast. howTheyKnow is witnessed (they are on stage in that chapter: a cast member must be among the act's present, never only on some routes), told-by (source is whoever told them, someone they meet on stage in this or an earlier chapter), read (source is the key of one of your documents, below) or omniscient (frame only). The one who did it never tells; a suspect may, but never reliably.
  - form is prose, letter, diary, case-notes, testimony (a statement taken down) or document. person is first or third. vantage is immediate, or retrospective, and only a retrospective teller foreshadows, in the lines you give ("foreshadow") and never in any that names who did it or how. reliability is reliable, partial or unreliable. author is null, or an author pack's id (${authors.join(", ")}) when its teller writes it in their own hand, and hand says how. The story's own author's house rules hold in every section.
  - covers: what the section lands, from this chapter: { kind: "outcome", action } for what the reader's choice brought about (each action's outcome is its own: action is the key of the action it follows, or null for the outcome of whichever the reader took); { kind: "beat", index } for a beat of the act, counted from 0; { kind: "reveal", reveal } for a clue or moment the protagonist finds, by its key. Index, reveal and action are null where they do not apply. Every item a section lands must be one its teller could know; two sections may land the same event, each as its teller tells it. Things that are left to no section go to a section that can tell them.
  - mark is how the page shows a section: { kind: "break" } for a scene break, { kind: "heading", text } for a heading naming the teller ("Mrs. Hudson"), { kind: "form" } for the form's own marks (a dated letter). text is null except for a heading. Never a label that explains or judges.
  - closed: events of the chapter that happened out of sight or hearing, with the people who could know them (cast keys; "protagonist" for the protagonist). A section whose teller was not among them, and was not told by someone who was, may not land them.
  - documents: the papers a section may be read from, as { key, title, author, authorSource, holds, obtainedBy }: title is what it is called in a few words ("the dead man's ledger"); author is the cast key (or "protagonist") of whoever wrote it, null for papers no one in the story wrote (a notice, a public record), and authorSource whom the author had it from, if they set down what someone told them, else null: whoever reads the papers is no more independent of the author than the author is of themselves; holds lists each item it actually contains, as { chapter, item } with the item as in covers and the chapter it belongs to (an outcome it holds names the action it follows, so a document that holds one branch's outcome holds no other's): a section reading the document lands only items it holds, and an item it does not hold is told by no one who read it; obtainedBy is the event by which the story comes by it: { kind: "chapter", chapter, key: null } (a beat of that act puts it in hand, whatever the reader chose), { kind: "reveal", chapter: null, key } (it is found when that clue is) or { kind: "action", chapter: null, key } (it comes when that action is taken). A section can read a document only on the routes that have it by then. Leave documents empty if no section reads.
  - misreadings: what a teller gets wrong about a clue, as { reveal, teller, how, correctedIn }: reveal is the clue's key, teller the cast member's name as in the cast, how what they wrongly take it to mean (never the truth, never anything that gives the answer away), and correctedIn the later chapter that shows they were mistaken. The teller must tell a section of an earlier chapter, and not reliably.`;
}

const coverIn = (c: CoverOut): CoverRef => (c.kind === "outcome" ? { kind: "outcome", ...(c.action ? { action: c.action } : {}) } : c.kind === "beat" ? { kind: "beat", index: c.index ?? 0 } : { kind: "reveal", key: c.reveal ?? "" });
const coverOut = (c: CoverRef): CoverOut => ({ kind: c.kind, index: c.kind === "beat" ? c.index : null, reveal: c.kind === "reveal" ? c.key : null, action: c.kind === "outcome" ? (c.action ?? null) : null });

/** How far a kind of teller stands from what they tell, unless the planner says: a chronicler writes it up from a distance, a frame voice stands back. */
const distanceOf = (kind: (typeof TELLER_KINDS)[number]): TellingProfile["narrator"]["distance"] => (kind === "frame" ? "far" : kind === "chronicler" ? "middle" : "close");

/** The plan's own tellings and misreadings from the planner's: the author a section names is that pack's latest version, the tense is past, and the rest is as written. */
export function tellingsFrom(planned: PlannedTellings): Pick<StoryPlan, "tellings" | "misreadings" | "documents"> {
  const latest = (id: string) => listPacks("author").findLast((p) => p.id === id)?.version ?? 1;
  const tellings = planned.chapters.map((c): ChapterTelling => ({
    chapter: c.chapter,
    telling: null,
    sections: c.sections.map((s) => ({
      telling: {
        author: { pack: s.author ? { id: s.author, version: latest(s.author) } : { ...WORLD_VOICE }, voice: s.hand },
        narrator: { teller: s.teller, person: s.person === "first" ? 1 : 3, tense: "past", distance: distanceOf(s.teller.kind), vantage: s.vantage, reliability: s.reliability },
        form: s.form,
      },
      covers: s.covers.map(coverIn),
      mark: s.mark,
      foreshadow: s.foreshadow,
    })),
    closed: c.closed.map((x) => ({ item: coverIn(x.item), knownTo: x.knownTo })),
  }));
  const documents = planned.documents.map((d) => ({ ...d, holds: d.holds.map((h) => ({ chapter: h.chapter, item: coverIn(h.item) })) }));
  return { ...(tellings.length ? { tellings } : {}), ...(planned.misreadings.length ? { misreadings: planned.misreadings } : {}), ...(documents.length ? { documents } : {}) };
}

/** The planner's form of a plan's tellings and misreadings, for showing a planner the plan it made (a repair). A section told in the second person is shown in the third. */
export function plannedTellingsOf(plan: Pick<StoryPlan, "tellings" | "misreadings" | "documents">): PlannedTellings {
  return {
    chapters: (plan.tellings ?? [])
      .filter((c) => c.sections.length)
      .map((c): PlannedTellings["chapters"][number] => ({
        chapter: c.chapter,
        sections: c.sections.map((s): PlannedTellings["chapters"][number]["sections"][number] => ({
          teller: s.telling.narrator.teller,
          form: s.telling.form,
          person: s.telling.narrator.person === 1 ? "first" : "third",
          vantage: s.telling.narrator.vantage,
          reliability: s.telling.narrator.reliability,
          author: s.telling.author.pack.id === WORLD_VOICE.id ? null : s.telling.author.pack.id,
          hand: s.telling.author.voice,
          covers: s.covers.map(coverOut),
          mark: s.mark,
          foreshadow: s.foreshadow,
        })),
        closed: c.closed.map((x) => ({ item: coverOut(x.item), knownTo: x.knownTo })),
      })),
    misreadings: plan.misreadings ?? [],
    documents: (plan.documents ?? []).map((d) => ({ ...d, holds: d.holds.map((h) => ({ chapter: h.chapter, item: coverOut(h.item) })) })),
  };
}

/** The plan with the tellings and misreadings a planner wrote; the plan itself when it wrote none. */
export const withTellings = (plan: StoryPlan, planned: PlannedTellings | undefined): StoryPlan => (planned ? { ...plan, ...tellingsFrom(planned) } : plan);

/**
 * The version a tellings variant of the mystery's planner prompt takes: 20 for the planner at 9, past every number the
 * plain prompt's variants and earlier tellings texts used on the way here (10 to 19); its cast-section variants are in
 * MYSTERY_CAST_VERSIONS (planner.ts). A genre's own is derived from its text (prompt-version.ts).
 */
export const withTellingsVersion = (version: number) => version + 11;

