// The telling profile (plan/book-engine/c-author-and-narrator.md, C1 and C2): who writes a story, who tells it, in what
// person, tense and form, and how a chapter can change any of these inside itself. Pure data and checks, with no model
// and no storage. A story has a default telling (the four modes of plan-parts.ts, converted by profileOf), a chapter may
// override it, and a chapter's brief may hold sections, each with its own telling, the must items it lands, and what its
// teller could know.
import { z } from "zod";
import { getPack } from "@/src/packs";
import type { GenrePack } from "@/src/packs/schema";
import type { StoryPlan } from "./plan";
import { key, line, type Telling as LegacyTelling } from "./plan-parts";
import type { NarrationTerms } from "./terms";

/** Who can narrate a stretch of the story. */
export const TELLER_KINDS = ["protagonist", "cast", "third-party", "chronicler", "frame"] as const;
export type TellerKind = (typeof TELLER_KINDS)[number];
/** How a teller knows what they tell: they were there, someone told them, they read it, or (a frame voice only) they know everything the story allows. */
export const HOW_THEY_KNOW = ["witnessed", "told-by", "read", "omniscient"] as const;
export type HowTheyKnow = (typeof HOW_THEY_KNOW)[number];
export const FORMS = ["prose", "letter", "diary", "case-notes", "testimony", "document"] as const;
export type Form = (typeof FORMS)[number];

const name = z.string().trim().min(1).max(80);

export const Teller = z.object({
  kind: z.enum(TELLER_KINDS),
  /** As the cast sheet or the settings give it: null for the protagonist and for a frame voice with no one behind it. */
  name: name.nullable(),
  howTheyKnow: z.enum(HOW_THEY_KNOW),
  /** For told-by: whom they were told by. For read: the document, in a few words. Null otherwise. */
  source: z.string().trim().min(1).max(120).nullable(),
});
export type Teller = z.infer<typeof Teller>;

export const Narrator = z.object({
  teller: Teller,
  person: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  tense: z.enum(["past", "present"]),
  distance: z.enum(["close", "middle", "far"]),
  vantage: z.enum(["immediate", "retrospective"]),
  reliability: z.enum(["reliable", "partial", "unreliable"]),
});
export type Narrator = z.infer<typeof Narrator>;

/** The author pack a stretch is written in, and a line on the hand when its teller writes it ("Agnes's own hand: plain, hurried"). */
export const Author = z.object({
  pack: z.object({ id: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/), version: z.number().int().min(1) }),
  voice: z.string().trim().min(1).max(300).nullable(),
});
export type Author = z.infer<typeof Author>;

export const TellingProfile = z.object({ author: Author, narrator: Narrator, form: z.enum(FORMS) });
export type TellingProfile = z.infer<typeof TellingProfile>;

/** How the page shows a switch: a scene break, a heading naming the teller, or the form's own marks (a dated letter). Never a label that explains or judges. */
export const Mark = z.object({ kind: z.enum(["break", "heading", "form"]), text: line.nullable() });
export type Mark = z.infer<typeof Mark>;

/**
 * One thing of a chapter a section lands: the outcome of an action (what the reader's choice brought about: each action's
 * is its own, so `action` names it; left out, the outcome of whichever action was taken), a beat (by its place in the
 * act's beats), or a reveal.
 */
export const CoverRef = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("outcome"), action: key.optional() }),
  z.object({ kind: z.literal("beat"), index: z.number().int().min(0).max(30) }),
  z.object({ kind: z.literal("reveal"), key }),
]);
export type CoverRef = z.infer<typeof CoverRef>;

/** What a must item of a brief is, by its place in the plan: the action's outcome, a beat, a reveal found, the cost of the choice made (felt on stage), or anything else the brief says (how the story ends). */
export const ItemRef = z.discriminatedUnion("kind", [...CoverRef.options, z.object({ kind: z.literal("cost") }), z.object({ kind: z.literal("other") })]);
export type ItemRef = z.infer<typeof ItemRef>;

/** A section as the plan has it. The brief adds who its knower is and what its must items are. */
export const PlannedSection = z.object({
  telling: TellingProfile,
  covers: z.array(CoverRef).max(12),
  mark: Mark,
  /** Lines a retrospective teller may foreshadow ("had I known"), and only these. */
  foreshadow: z.array(line).max(3).default([]),
});
export type PlannedSection = z.infer<typeof PlannedSection>;

/** What a chapter's telling is, where it is not the story's own. Sections, or one override for the whole chapter, never both. */
export const ChapterTelling = z.object({
  chapter: z.number().int().min(1).max(24),
  telling: TellingProfile.nullable().default(null),
  sections: z.array(PlannedSection).max(8).default([]),
  /** Things that happened out of sight or earshot: only these people (cast keys, or "protagonist") could know them. */
  closed: z.array(z.object({ item: CoverRef, knownTo: z.array(z.string()).min(1) })).default([]),
});
export type ChapterTelling = z.infer<typeof ChapterTelling>;

/** A teller who gets a reveal wrong: what they take it to mean (never the answer), and the chapter that corrects it. */
export const Misreading = z.object({ reveal: key, teller: name, how: line, correctedIn: z.number().int().min(2).max(24) });
export type Misreading = z.infer<typeof Misreading>;

/** One thing a document holds: an item of a chapter (the action's outcome, a beat of its act, a reveal), as a section of that chapter lands it. */
export const DocumentItem = z.object({ chapter: z.number().int().min(1).max(24), item: CoverRef });
export type DocumentItem = z.infer<typeof DocumentItem>;

/** The event on a route by which a document comes to hand: a chapter reached (a beat of its act puts it there, on every route), a reveal found, or an action taken. */
export const DocumentSource = z.object({ kind: z.enum(["chapter", "reveal", "action"]), chapter: z.number().int().min(1).max(24).nullable(), key: key.nullable() });
export type DocumentSource = z.infer<typeof DocumentSource>;

/**
 * Papers in the story that a teller may read (C1: how they know, "read"): a letter, a diary, a ledger. It holds exactly the
 * items listed, which a section reading it may land and nothing else, and it is the teller's from the route event that
 * brings it to hand. A section that reads names it by key (the teller's `source`).
 */
export const PlanDocument = z.object({
  key,
  /** Who wrote it: a cast key, or "protagonist"; null for papers no one in the story wrote (a notice, a public record). A section that reads it is no more independent of the author than the author's own word is. */
  author: key.nullable().default(null),
  /** Whom the author had it from, when they wrote what someone told them (a cast key, or "protagonist"), or null. */
  authorSource: key.nullable().default(null),
  /** What it is called, in a few words, as the voice sheet says it ("the dead man's ledger"). */
  title: z.string().trim().min(1).max(80),
  holds: z.array(DocumentItem).min(1).max(16),
  obtainedBy: DocumentSource,
});
export type PlanDocument = z.infer<typeof PlanDocument>;

/** What the brief holds of a section: its telling, the must items it lands (by place in `must`), and who knows what it tells. */
export const BriefSection = z.object({
  telling: TellingProfile,
  /** Indexes into the brief's must: what this section lands. Several sections may land the same event, each from its own teller. */
  covers: z.array(z.number().int().min(0)),
  /** Whose knowledge bounds the section: the teller's name, or null for a frame voice with no one behind it. */
  knower: z.string().nullable(),
  howTheyKnow: z.enum(HOW_THEY_KNOW),
  mark: Mark,
  /** The fewest words the section has. */
  minWords: z.number().int().min(0),
  /** What a retrospective teller may foreshadow here, and nothing else. */
  foreshadow: z.array(z.string()),
  /** Colour for this section alone: what its teller gets wrong, to be carried and never corrected here. */
  may: z.array(z.string()),
});
export type BriefSection = z.infer<typeof BriefSection>;

/** The reader's narration settings: what the edition page offers and Settings carries (C9). */
export const NarrationSettings = z.object({
  tense: z.enum(["past", "present"]),
  /** The kind of teller the reader chose, and who it is: null name for the protagonist. */
  teller: z.object({ kind: z.enum(["protagonist", "chronicler", "third-party"]), name: name.nullable() }),
  author: z.object({ id: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/), version: z.number().int().min(1) }),
});
export type NarrationSettings = z.infer<typeof NarrationSettings>;

export const WORLD_VOICE = { id: "world-voice", version: 1 } as const;
export const DEFAULT_NARRATION: NarrationSettings = { tense: "past", teller: { kind: "protagonist", name: null }, author: WORLD_VOICE };

const lower = (s: string) => s.trim().toLowerCase();
/** Whether two names are one person's: equal, or one the other with a title or a first name left out. */
export const sameName = (a: string, b: string) => {
  const [x, y] = [lower(a), lower(b)];
  return x !== "" && y !== "" && (x === y || x.includes(y) || y.includes(x));
};

/**
 * The story's default telling at a chapter: the four telling modes of the plan, converted, with the reader's narration
 * settings laid over them. close and time-jumps tell the protagonist's chapters through them; alternating hands the even
 * chapters to the second viewpoint; narrator has a cast member tell it in the first person. Stories begun before the
 * settings existed have none, and read as the modes always read: a past tense, the world's own voice.
 */
export function profileOf(telling: LegacyTelling | null, protagonist: string, chapter: number, person: "second" | "third", narration?: NarrationSettings): TellingProfile {
  const set = narration ?? DEFAULT_NARRATION;
  const viewpoints = telling?.viewpoints ?? [];
  const base = { distance: "close", vantage: "immediate", reliability: "reliable", tense: set.tense } as const;
  const author: Author = { pack: set.author, voice: null };
  const told = (n: Omit<Narrator, "distance" | "vantage" | "reliability" | "tense">): TellingProfile => ({ author, narrator: { ...base, ...n }, form: "prose" });
  if (telling?.mode === "narrator" && viewpoints[1]) {
    return told({ teller: { kind: "cast", name: viewpoints[1].name, howTheyKnow: "witnessed", source: null }, person: 1 });
  }
  if (telling?.mode === "alternating" && viewpoints[1] && chapter % 2 === 0) {
    return told({ teller: { kind: "cast", name: viewpoints[1].name, howTheyKnow: "witnessed", source: null }, person: person === "second" ? 2 : 3 });
  }
  const chosen = set.teller;
  if (chosen.kind !== "protagonist" && chosen.name) {
    // A teller the reader chose for the whole story: a chronicler writes it up from what the protagonist told, a third party saw it.
    const how = chosen.kind === "chronicler" ? ({ howTheyKnow: "told-by", source: protagonist } as const) : ({ howTheyKnow: "witnessed", source: null } as const);
    return { author, narrator: { ...base, teller: { kind: chosen.kind, name: chosen.name, ...how }, person: 1, distance: "middle", vantage: "retrospective" }, form: "prose" };
  }
  return told({ teller: { kind: "protagonist", name: null, howTheyKnow: "witnessed", source: null }, person: person === "second" ? 2 : 3 });
}

/** The form a chapter opens in, which the choices before it are worded for ("what Agnes writes back"). */
export const chapterForm = (plan: Pick<StoryPlan, "tellings">, chapter: number): Form => {
  const ct = chapterTelling(plan, chapter);
  return ct?.sections[0]?.telling.form ?? ct?.telling?.form ?? "prose";
};

/** The plan's telling for a chapter, if it has one. */
export const chapterTelling = (plan: Pick<StoryPlan, "tellings">, chapter: number): ChapterTelling | undefined => plan.tellings?.find((t) => t.chapter === chapter);

/** The switches a move from one telling to the next makes, as the genre's telling rules name them: "teller:third-party", "form:diary", "author:any", "person:1", "tense:present". */
export function switchesBetween(from: TellingProfile, to: TellingProfile): string[] {
  const a = from.narrator;
  const b = to.narrator;
  const out: string[] = [];
  if (a.teller.kind !== b.teller.kind || (a.teller.name ?? "") !== (b.teller.name ?? "")) out.push(`teller:${b.teller.kind}`);
  if (from.form !== to.form) out.push(`form:${to.form}`);
  if (from.author.pack.id !== to.author.pack.id || from.author.voice !== to.author.voice) out.push("author:any");
  if (a.person !== b.person) out.push(`person:${b.person}`);
  if (a.tense !== b.tense) out.push(`tense:${b.tense}`);
  return out;
}

/** The line that opens a section in the writer's output, which typeset.ts keeps as a mark of the stored paragraph; null where the form's own marks open it. */
export function markLine(mark: Mark): string | null {
  if (mark.kind === "break") return "@break";
  if (mark.kind === "heading") return `@heading ${mark.text ?? ""}`.trimEnd();
  return null;
}

/** A person a reader may ask to tell a story, as the plan allows it. */
export interface TellerOption {
  kind: "protagonist" | "chronicler" | "third-party";
  name: string | null;
}

type Cast = StoryPlan["cast"][number];

const suspectKeys = (plan: Pick<StoryPlan, "threads">) => new Set(plan.threads.flatMap((t) => [...t.suspects, ...(t.answer.target ? [t.answer.target] : [])]));

/** Cast members who may tell as a third party or a chronicler: not a suspect, not holding a part in the genre's shape, and not the second viewpoint (who acts). */
function outsiders(plan: Pick<StoryPlan, "cast" | "threads" | "telling">): Cast[] {
  const suspects = suspectKeys(plan);
  const second = plan.telling?.mode === "alternating" || plan.telling?.mode === "narrator" ? plan.telling.viewpoints[1]?.name : undefined;
  return plan.cast.filter((c) => c.role === null && !suspects.has(c.key) && !(second && sameName(c.name, second)));
}

/**
 * Who the plan lets a reader pick as the teller of the whole story (C9): the protagonist always; a chronicler where the
 * cast has someone outside the plot's moving parts (a friend writing it up from what the protagonist told them); a third
 * party where such a person is on stage in every chapter. A story that already has a narrator or a second viewpoint keeps its own.
 */
export function tellerOptions(plan: Pick<StoryPlan, "cast" | "threads" | "telling" | "acts">): TellerOption[] {
  const options: TellerOption[] = [{ kind: "protagonist", name: null }];
  if (plan.telling && (plan.telling.mode === "alternating" || plan.telling.mode === "narrator")) return options;
  for (const c of outsiders(plan)) {
    options.push({ kind: "chronicler", name: c.name });
    if (plan.acts.every((a) => a.present.includes(c.key))) options.push({ kind: "third-party", name: c.name });
  }
  return options;
}

interface Scene {
  /** Names (as the cast gives them) certainly on stage in the chapter: whatever route led there. */
  certain: Set<string>;
}

/** Who is on stage in a chapter whatever route led there: its act's people, whoever every action leading to it brings, the protagonist and whoever the telling acts through. */
function scene(plan: StoryPlan, protagonist: string, chapter: number): Scene {
  const act = plan.acts[chapter - 1];
  const named = (keys: string[]) => keys.flatMap((k) => plan.cast.find((c) => c.key === k)?.name ?? []);
  const leading = plan.actions.filter((a) => a.after === chapter - 1);
  const actor = plan.telling?.mode === "alternating" && plan.telling.viewpoints[1] && chapter % 2 === 0 ? [plan.telling.viewpoints[1].name] : [];
  const every = leading.length ? act.present.concat(leading.map((a) => a.present).reduce((x, y) => x.filter((k) => y.includes(k)))) : act.present;
  return { certain: new Set([protagonist, ...actor, ...named(every)]) };
}

/** Whether a plan's reference to an item (a closed list's) is to this item of a brief: an outcome is the action's own, so one that names an action is not another branch's. */
function refMatches(spec: CoverRef, item: ItemRef): boolean {
  if (spec.kind !== item.kind) return false;
  if (spec.kind === "outcome") return !spec.action || !(item as { action?: string }).action || spec.action === (item as { action?: string }).action;
  return spec.kind === "beat" ? spec.index === (item as { index: number }).index : spec.key === (item as { key: string }).key;
}
const refName = (ref: CoverRef) => (ref.kind === "outcome" ? (ref.action ? `the outcome of "${ref.action}"` : "the chapter's opening outcome") : ref.kind === "beat" ? `beat ${ref.index + 1}` : `the reveal "${ref.key}"`);

/** The key a person goes by in a plan's closed lists: "protagonist" for the protagonist, else their cast key, else "". */
const keyIn = (plan: Pick<StoryPlan, "cast">, protagonist: string, name: string | null) => (name === null ? "" : sameName(name, protagonist) ? "protagonist" : (plan.cast.find((c) => sameName(c.name, name))?.key ?? ""));

/** Whether a document comes to hand on a route by a chapter: the chapter it comes in is reached, the reveal is found, the action is taken. */
export function obtained(doc: PlanDocument, chapter: number, route: { found: string[]; taken: { key: string }[] }): boolean {
  const { kind, chapter: at, key: k } = doc.obtainedBy;
  return kind === "chapter" ? (at ?? Infinity) <= chapter : kind === "reveal" ? route.found.includes(k ?? "") : route.taken.some((a) => a.key === k);
}

/** The words for how a document comes to hand. */
export const comesBy = (doc: PlanDocument) => {
  const { kind, chapter, key: k } = doc.obtainedBy;
  return kind === "chapter" ? `in chapter ${chapter}` : kind === "reveal" ? `when the reveal "${k}" is found` : `when the action "${k}" is taken`;
};

/**
 * Why a teller could not tell an item of a chapter, or null when they could (C4, C8). An all-knowing frame voice can tell
 * anything the brief allows. A teller who read tells only what the document they read holds, as the plan lists it. Anyone
 * else could not tell what the chapter's `closed` list keeps from them (witnessed: it happened where they were not; told:
 * the one who told them was not there), nor where the story leaves everyone, which only the protagonist could tell.
 */
export function cannotTell(plan: Pick<StoryPlan, "cast" | "documents">, protagonist: string, ct: ChapterTelling | undefined, chapter: number, teller: Teller, item: ItemRef): string | null {
  if (teller.howTheyKnow === "omniscient") return null;
  if (teller.howTheyKnow === "read") {
    const doc = plan.documents?.find((d) => d.key === teller.source);
    if (!doc) return `the document "${teller.source}" is not one the plan has`;
    // An outcome is held as the action's own: a document that holds the outcome of one branch holds no other's.
    const holds = (h: CoverRef) => (h.kind === "outcome" ? item.kind === "outcome" && Boolean(h.action) && h.action === item.action : refMatches(h, item));
    return item.kind !== "other" && item.kind !== "cost" && doc.holds.some((h) => h.chapter === chapter && holds(h.item)) ? null : `it is not among what ${doc.title} holds`;
  }
  if (item.kind === "cost") return null;
  if (item.kind === "other") return teller.kind === "protagonist" ? null : "it is about how the story goes on, which only the protagonist or an all-knowing voice could tell";
  const closed = ct?.closed.find((c) => refMatches(c.item, item));
  if (closed) {
    const speaker = teller.howTheyKnow === "told-by" ? keyIn(plan, protagonist, teller.source) : teller.kind === "protagonist" ? "protagonist" : keyIn(plan, protagonist, teller.name);
    if (!closed.knownTo.includes(speaker)) return `it happened where only ${closed.knownTo.join(", ")} could know it${teller.howTheyKnow === "told-by" ? `, and ${teller.source} was not among them` : ""}`;
  }
  return null;
}

/**
 * Every rule code can check on how a plan is told beyond its four modes (C8): each chapter's sections, the tellers they
 * name and how those tellers know what they tell, whether a teller could know what a section lands, the genre's limits on
 * sections, the misreadings. Empty for a plan with no tellings and no misreadings, which is every plan made before this.
 */
export function tellingProfileProblems(plan: StoryPlan, pack: Pick<GenrePack, "label" | "telling" | "wordRanges">): string[] {
  const problems: string[] = [];
  const tellings = plan.tellings ?? [];
  const protagonist = plan.telling?.viewpoints[0]?.name ?? "";
  const chapters = plan.acts.length;
  const suspects = suspectKeys(plan);
  const genre = pack.label.toLowerCase();
  const seen = new Set<number>();
  for (const ct of tellings) {
    const here = `chapter ${ct.chapter}`;
    if (ct.chapter > chapters) {
      problems.push(`${here} is told differently, but the story has ${chapters} chapters`);
      continue;
    }
    if (seen.has(ct.chapter)) problems.push(`${here} has its telling set twice`);
    seen.add(ct.chapter);
    if (ct.telling && ct.sections.length) problems.push(`${here} has both a telling of its own and sections: a chapter has one or the other`);
    const profiles = ct.telling ? [{ telling: ct.telling, covers: [] as CoverRef[], mark: { kind: "break", text: null } as Mark, foreshadow: [] as string[] }] : ct.sections;
    const range = wordsFor(plan, pack, ct.chapter);
    if (ct.sections.length > pack.telling.maxSections) problems.push(`${here} has ${ct.sections.length} sections; the ${genre} genre has at most ${pack.telling.maxSections} a chapter`);
    else if (ct.sections.length && ct.sections.length * pack.telling.minSectionWords > range.max) problems.push(`${here} has room for ${range.max} words, which ${ct.sections.length} sections of at least ${pack.telling.minSectionWords} words do not fit`);
    const stage = scene(plan, protagonist, ct.chapter);
    const beats = plan.acts[ct.chapter - 1].beats;

    for (const ref of [...ct.sections.flatMap((s) => s.covers), ...ct.closed.map((c) => c.item)]) {
      if (ref.kind === "beat" && ref.index >= beats.length) problems.push(`${here}: ${refName(ref)} does not exist; the chapter has ${beats.length}`);
      if (ref.kind === "reveal" && !plan.threads.some((t) => t.reveals.some((r) => r.key === ref.key))) problems.push(`${here}: ${refName(ref)} does not exist`);
      if (ref.kind === "outcome" && ref.action && !plan.actions.some((a) => a.key === ref.action && a.after === ct.chapter - 1)) problems.push(`${here}: ${refName(ref)}: no action of that key leads to chapter ${ct.chapter}`);
    }
    for (const c of ct.closed) for (const who of c.knownTo) if (who !== "protagonist" && !plan.cast.some((m) => m.key === who)) problems.push(`${here}: ${refName(c.item)} is known to "${who}", who is not in the cast`);

    profiles.forEach((section, i) => {
      const n = ct.sections.length > 1 ? `section ${i + 1} of ${here}` : ct.sections.length ? `the section of ${here}` : here;
      const { teller, vantage, reliability } = section.telling.narrator;
      const form = section.telling.form;
      const member = teller.name ? plan.cast.find((c) => sameName(c.name, teller.name!)) : undefined;
      const known = (who: string | null) => (who ? sameName(who, protagonist) || plan.cast.some((c) => sameName(c.name, who)) : false);
      const onStage = (who: string, among: Set<string>) => [...among].some((s) => sameName(s, who));

      if (!getPack("author", section.telling.author.pack.id, section.telling.author.pack.version)) problems.push(`${n}: the author pack ${section.telling.author.pack.id}@${section.telling.author.pack.version} is not one this build has`);

      // Who may tell, by kind.
      if (teller.kind === "protagonist" && teller.name && !sameName(teller.name, protagonist)) problems.push(`${n}: the protagonist's section names "${teller.name}", who is not the protagonist`);
      if (teller.kind !== "protagonist" && teller.kind !== "frame" && !member) problems.push(`${n}: the teller ${teller.name ? `"${teller.name}"` : "(unnamed)"} must be a cast member, named exactly as in the cast`);
      if (member) {
        if (teller.kind === "protagonist" || teller.kind === "frame") problems.push(`${n}: "${member.name}" is in the cast, so cannot be the ${teller.kind === "frame" ? "frame voice" : "protagonist"}`);
        if (plan.threads.some((t) => t.answer.target === member.key)) problems.push(`${n}: "${member.name}" is the answer to the story's question, who knows it, and may not tell any part of it`);
        else if ((teller.kind === "third-party" || teller.kind === "chronicler") && (member.role !== null || suspects.has(member.key))) problems.push(`${n}: a ${teller.kind} stands outside the plot, so "${member.name}", who ${suspects.has(member.key) ? "is a suspect" : `holds the part "${member.role}"`}, cannot be one`);
        else if (suspects.has(member.key) && reliability === "reliable") problems.push(`${n}: "${member.name}" is a suspect, whose account is partial or unreliable, never reliable`);
        if (plan.telling && (plan.telling.mode === "alternating" || plan.telling.mode === "narrator") && teller.kind === "third-party" && plan.telling.viewpoints[1] && sameName(plan.telling.viewpoints[1].name, member.name)) problems.push(`${n}: "${member.name}" acts in the story, so is not a third party`);
      }

      // How they know.
      if (teller.howTheyKnow === "omniscient" && teller.kind !== "frame") problems.push(`${n}: only a frame voice is omniscient`);
      if (teller.kind === "frame" && teller.howTheyKnow === "witnessed") problems.push(`${n}: a frame voice was not on stage; it reads, is told, or knows all`);
      if (teller.howTheyKnow === "witnessed" && teller.kind !== "frame") {
        const who = teller.kind === "protagonist" ? protagonist : (member?.name ?? "");
        if (who && !onStage(who, stage.certain)) problems.push(`${n}: "${who}" is to have witnessed it, but is not on stage in chapter ${ct.chapter}`);
      }
      // Who told them, and what they read, is settled on each route (routeSectionProblems): not every route has met them, or has the document.
      if (teller.howTheyKnow === "told-by") {
        if (!teller.source) problems.push(`${n}: a teller who was told names who told them`);
        else if (!known(teller.source)) problems.push(`${n}: "${teller.source}", who told ${teller.name ?? "the teller"}, is not in the story`);
      }
      if (teller.howTheyKnow === "read") {
        if (!teller.source) problems.push(`${n}: a teller who read it names the document, by its key`);
        else if (!plan.documents?.some((d) => d.key === teller.source)) problems.push(`${n}: the document "${teller.source}" is not one of the plan's documents`);
      }
      if (form === "diary" && teller.kind === "frame") problems.push(`${n}: a diary is written by someone in the story, not a frame voice`);

      // What they could know of what happened out of their sight: each item the section lands (what the route's brief adds is checked by routeSectionProblems).
      const section_ = ct.sections[i];
      for (const ref of section_?.covers ?? []) {
        // What a document holds of a chapter's outcome is the action's own: a cover that names no action is checked on each route.
        if (teller.howTheyKnow === "read" && ref.kind === "outcome" && !ref.action) continue;
        const why = cannotTell(plan, protagonist, ct, ct.chapter, teller, ref);
        if (why) problems.push(`${n}: ${teller.name ?? "the protagonist"} could not have known ${refName(ref)}: ${why}`);
      }
      if (section_?.foreshadow.length && vantage !== "retrospective") problems.push(`${n}: only a retrospective teller may foreshadow ("had I known"); this one tells it as it happens`);
      if (ct.sections.length && !section_?.covers.length) problems.push(`${n}: a section lands something of the chapter`);
      if (section.mark.kind === "heading" && !section.mark.text) problems.push(`${n}: a heading mark names the teller`);
      if (section.mark.kind !== "heading" && section.mark.text) problems.push(`${n}: only a heading mark has text`);
    });

    // A switch happens only at a section boundary, and the genre favours it.
    const sectionProfiles = ct.sections.map((s) => s.telling);
    sectionProfiles.slice(1).forEach((p, i) => {
      const moves = switchesBetween(sectionProfiles[i], p);
      if (!moves.length) problems.push(`sections ${i + 1} and ${i + 2} of chapter ${ct.chapter} are told the same way: a section boundary is a change of teller, form, author, person or tense`);
      // A change of person or tense that comes with a new teller, form or author is part of it, and needs no favour of its own.
      const whole = moves.some((m) => /^(?:teller|form|author):/.test(m));
      for (const move of moves) if (!(whole && /^(?:person|tense):/.test(move)) && !pack.telling.switches.includes(move)) problems.push(`the ${genre} genre does not favour a switch "${move}" inside a chapter (sections ${i + 1} and ${i + 2} of chapter ${ct.chapter})`);
    });
  }

  const documents = plan.documents ?? [];
  documents.forEach((d, i) => {
    const here = `document "${d.key}"`;
    if (documents.findIndex((x) => x.key === d.key) !== i) problems.push(`${here} is in the plan twice`);
    const { kind, chapter: at, key: k } = d.obtainedBy;
    for (const [what, who] of [["written by", d.author], ["had from", d.authorSource]] as const) {
      if (who !== null && who !== "protagonist" && !plan.cast.some((c) => c.key === who)) problems.push(`${here} is ${what} "${who}", who is not in the cast`);
    }
    if (d.author !== null && d.author === d.authorSource) problems.push(`${here} is written by someone who had it from themselves`);
    if (d.author === null && d.authorSource !== null) problems.push(`${here} has a source for its author but no author`);
    if (kind === "chapter" && (at === null || at > chapters)) problems.push(`${here} comes to hand in chapter ${at}, which the story does not have`);
    if (kind === "reveal" && !plan.threads.some((t) => t.reveals.some((r) => r.key === k))) problems.push(`${here} comes to hand when the reveal "${k}" is found, which the plan does not have`);
    if (kind === "action" && !plan.actions.some((a) => a.key === k)) problems.push(`${here} comes to hand when the action "${k}" is taken, which the plan does not have`);
    for (const h of d.holds) {
      if (h.chapter > chapters) problems.push(`${here} holds an item of chapter ${h.chapter}, which the story does not have`);
      else if (h.item.kind === "beat" && h.item.index >= plan.acts[h.chapter - 1].beats.length) problems.push(`${here} holds ${refName(h.item)} of chapter ${h.chapter}, which has ${plan.acts[h.chapter - 1].beats.length}`);
      else if (h.item.kind === "reveal" && !plan.threads.some((t) => t.reveals.some((r) => r.key === (h.item as { key: string }).key))) problems.push(`${here} holds ${refName(h.item)}, which the plan does not have`);
      else if (h.item.kind === "outcome") {
        const action = h.item.action;
        if (!action) problems.push(`${here} holds an outcome of chapter ${h.chapter} without saying whose: each action's is its own, so it names the action`);
        else if (!plan.actions.some((a) => a.key === action && a.after === h.chapter - 1)) problems.push(`${here} holds the outcome of "${action}", which no action leading to chapter ${h.chapter} has`);
      }
    }
  });

  for (const m of plan.misreadings ?? []) {
    const reveal = plan.threads.flatMap((t) => t.reveals).find((r) => r.key === m.reveal);
    if (!reveal) {
      problems.push(`a misreading is of the reveal "${m.reveal}", which the plan does not have`);
      continue;
    }
    if (m.correctedIn > chapters) problems.push(`the misreading of "${m.reveal}" by ${m.teller} is corrected in chapter ${m.correctedIn}, but the story has ${chapters} chapters`);
    const tellers = tellings.flatMap((ct) => (ct.telling ? [{ ct, narrator: ct.telling.narrator }] : ct.sections.map((s) => ({ ct, narrator: s.telling.narrator })))).filter((t) => t.narrator.teller.name && sameName(t.narrator.teller.name, m.teller));
    if (!tellers.length) problems.push(`${m.teller} misreads "${m.reveal}", but tells no chapter or section of the plan`);
    else if (tellers.every((t) => t.narrator.reliability === "reliable")) problems.push(`${m.teller} misreads "${m.reveal}", but is a reliable teller: a misreading needs a partial or unreliable one`);
    if (tellers.some((t) => t.ct.chapter >= m.correctedIn)) problems.push(`${m.teller}'s misreading of "${m.reveal}" is corrected in chapter ${m.correctedIn}, which they tell: it must be corrected in a later chapter than any they tell it in`);
  }
  return problems;
}

/** The words a chapter has, by the pack: the range of a chapter or of the story's last. */
function wordsFor(plan: Pick<StoryPlan, "acts">, pack: Pick<GenrePack, "wordRanges">, number: number): { min: number; max: number } {
  const [min, max] = number === plan.acts.length ? pack.wordRanges.final : pack.wordRanges.chapter;
  return { min, max };
}

/**
 * What is wrong with a chapter's sections on the route actually taken (C8): every must item of the brief is landed by some
 * section, and by one whose teller could tell it; a teller who read a document has it on this route (the chapter reached, the
 * reveal found or the action taken that brings it to hand, never an untaken branch or a reveal found later) and lands only
 * what it holds; a teller who was told met the one who told them on this route. `found` are the reveals found and `taken`
 * the actions taken to come to this chapter.
 */
export function routeSectionProblems(
  plan: StoryPlan,
  brief: { chapter: { number: number }; must: string[]; items?: ItemRef[]; sections?: BriefSection[] },
  route: { found: string[]; taken: StoryPlan["actions"] },
): string[] {
  const sections = brief.sections;
  if (!sections) return [];
  const problems: string[] = [];
  const number = brief.chapter.number;
  const ct = chapterTelling(plan, number);
  const protagonist = plan.telling?.viewpoints[0]?.name ?? "";
  const clip = (t: string) => (t.length > 60 ? `${t.slice(0, 57)}...` : t);
  brief.must.forEach((text, m) => {
    if (!sections.some((s) => s.covers.includes(m))) problems.push(`chapter ${number}: must item ${m + 1} ("${clip(text)}") is landed by no section whose teller could tell it`);
  });
  const stageAt = (chapter: number) => {
    const act = plan.acts[chapter - 1];
    const keys = [...act.present, ...(route.taken[chapter - 2]?.present ?? [])];
    return [protagonist, ...keys.flatMap((k) => plan.cast.find((c) => c.key === k)?.name ?? [])];
  };
  const along = `on the route [${route.taken.map((a) => a.key).join(", ")}]`;
  sections.forEach((s, i) => {
    const { teller } = s.telling.narrator;
    const n = sections.length > 1 ? `section ${i + 1} of chapter ${number}` : `chapter ${number}`;
    const who = teller.name ?? (teller.kind === "protagonist" ? protagonist : "the frame voice");
    for (const m of s.covers) {
      const item = brief.items?.[m] ?? ({ kind: "other" } as ItemRef);
      const why = cannotTell(plan, protagonist, ct, number, teller, item);
      if (why) problems.push(`${n}: ${who} cannot tell must item ${m + 1} ("${clip(brief.must[m])}"): ${why}`);
    }
    const doc = teller.howTheyKnow === "read" ? plan.documents?.find((d) => d.key === teller.source) : undefined;
    if (doc && !obtained(doc, number, route)) problems.push(`${n}: ${doc.title} has not come to hand ${along} (it comes ${comesBy(doc)})`);
    if (teller.howTheyKnow === "told-by" && teller.source && teller.kind !== "frame") {
      const met = Array.from({ length: number }, (_, c) => stageAt(c + 1)).some((here) => here.some((x) => sameName(x, who)) && here.some((x) => sameName(x, teller.source!)));
      if (!met) problems.push(`${n}: ${who} was told by "${teller.source}", whom no chapter up to ${number} puts on stage with them ${along}`);
    }
  });
  return problems;
}

/** Problems with a brief's sections that code can see in the brief alone: covers that point at no must item, a count over the genre's limit. */
export function briefSectionProblems(brief: { must: string[]; sections?: BriefSection[] }, pack: Pick<GenrePack, "telling" | "label">): string[] {
  const sections = brief.sections ?? [];
  const problems: string[] = [];
  if (sections.length > pack.telling.maxSections) problems.push(`the brief has ${sections.length} sections; the ${pack.label.toLowerCase()} genre has at most ${pack.telling.maxSections} a chapter`);
  sections.forEach((s, i) => {
    for (const c of s.covers) if (c >= brief.must.length) problems.push(`section ${i + 1} lands must item ${c + 1}, which the brief does not have`);
    if (!s.covers.length) problems.push(`section ${i + 1} lands nothing`);
  });
  return problems;
}

/**
 * Whether a section is an account (C4): told by someone in the story as their own telling, so what it states is their
 * claim and not yet the story's fact. A frame voice, and the protagonist's ordinary reliable prose (the story's own
 * narration), are narration. Everything else is an account: a witness, a chronicler, a diary, a letter, a statement.
 */
export function isAccount(telling: TellingProfile): boolean {
  const { teller, reliability } = telling.narrator;
  if (teller.kind === "frame") return false;
  return !(teller.kind === "protagonist" && telling.form === "prose" && reliability === "reliable");
}

/** Whether narration settings are the title's own: the world's voice, past tense, the protagonist telling. */
export const isDefaultNarration = (n: NarrationSettings | undefined) =>
  !n || (n.tense === DEFAULT_NARRATION.tense && n.teller.kind === "protagonist" && n.author.id === DEFAULT_NARRATION.author.id);

/**
 * How a story is begun, from what the reader asked on the edition page (C9): the person, and the narration settings when
 * the reader changed narration from the plan's own (a tense, a teller, an author). A story whose narration is the plan's
 * own records none, and is written under the writer's prompt of version 11, as every story begun before the telling
 * profile is; only a story with settings of its own, or sections in its plan, is written under the telling profile. A
 * person other than the plan's is no narration setting: the older prompt has it. Null when the plan cannot be told as
 * asked: a teller the plan does not allow (tellerOptions), an author no pack has. A teller other than the protagonist
 * tells in the first person, so a person the reader asked for is then not theirs to choose.
 */
export function narrationToBegin(
  plan: Pick<StoryPlan, "cast" | "threads" | "telling" | "acts">,
  asked: NarrationTerms | undefined,
): { person: "second" | "third"; narration?: NarrationSettings } | null {
  const teller = asked?.teller ?? DEFAULT_NARRATION.teller;
  if (!tellerOptions(plan).some((o) => o.kind === teller.kind && (o.name ?? null) === (teller.name ?? null))) return null;
  const author = asked?.author ? getPack("author", asked.author) : getPack("author", WORLD_VOICE.id, WORLD_VOICE.version);
  if (!author) return null;
  const own = plan.telling?.person ?? "third";
  const narration: NarrationSettings = { tense: asked?.tense ?? DEFAULT_NARRATION.tense, teller: { kind: teller.kind, name: teller.name ?? null }, author: { id: author.id, version: author.version } };
  return { person: teller.kind === "protagonist" ? (asked?.person ?? own) : own, ...(isDefaultNarration(narration) ? {} : { narration }) };
}

/**
 * The teller a reader chose for the whole story, who tells every chapter that has no sections of its own, and who told them
 * of it (a chronicler writes it up from what the protagonist told, so is no independent word on what the protagonist says);
 * null when the protagonist tells it.
 */
export const wholeTeller = (narration: NarrationSettings | undefined, protagonist: string): { name: string; source: string | null } | null =>
  narration && narration.teller.kind !== "protagonist" && narration.teller.name ? { name: narration.teller.name, source: narration.teller.kind === "chronicler" ? protagonist : null } : null;

/**
 * Who the papers of a plan came from, by the names a story's claims go by: for each document, its author and the person the
 * author had it from. A teller who reads a document is no more independent of these people than they are of themselves.
 */
export function documentMakers(plan: Pick<StoryPlan, "cast" | "documents">, protagonist: string): Record<string, string[]> {
  const named = (who: string | null) => (who === null ? [] : [who === "protagonist" ? protagonist : (plan.cast.find((c) => c.key === who)?.name ?? who)]);
  return Object.fromEntries((plan.documents ?? []).map((d) => [d.key, [...named(d.author), ...named(d.authorSource)]]));
}
