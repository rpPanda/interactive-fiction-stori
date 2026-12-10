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

/** One thing of a chapter a section lands: the action's outcome, a beat (by its place in the act's beats), or a reveal. */
export const CoverRef = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("outcome") }),
  z.object({ kind: z.literal("beat"), index: z.number().int().min(0).max(30) }),
  z.object({ kind: z.literal("reveal"), key }),
]);
export type CoverRef = z.infer<typeof CoverRef>;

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
  return x === y || x.includes(y) || y.includes(x);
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

/** Whether a stored plan or story uses anything of the telling profile beyond the four modes: the writer's new prompt is for these alone. */
export const usesProfile = (plan: Pick<StoryPlan, "tellings" | "misreadings">, narration?: NarrationSettings) =>
  Boolean(narration || plan.tellings?.length || plan.misreadings?.length);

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
 * cast has someone outside the plot's moving parts (Watson writing it up from what the protagonist told him); a third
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

const STOP = new Set(["the", "and", "that", "with", "from", "this", "were", "them", "their", "there", "into", "about", "paper", "papers", "letter", "letters", "diary", "notes", "note", "statement", "account", "written", "after", "before", "which", "what", "when"]);
const wordsOf = (text: string) => (text.toLowerCase().match(/[\p{L}]{4,}/gu) ?? []).map((w) => w.replace(/s$/, "")).filter((w) => !STOP.has(w));
const sharesWord = (a: string, b: string) => {
  const have = new Set(wordsOf(b));
  return wordsOf(a).some((w) => have.has(w));
};

interface Scene {
  /** Names (as the cast gives them) certainly on stage in the chapter: whatever route led there. */
  certain: Set<string>;
  /** Names that may be on stage, by some route. */
  possible: Set<string>;
}

/** Who is on stage in a chapter, as the plan has it. The protagonist always is; so is whoever the telling acts through. */
function scene(plan: StoryPlan, protagonist: string, chapter: number): Scene {
  const act = plan.acts[chapter - 1];
  const named = (keys: string[]) => keys.flatMap((k) => plan.cast.find((c) => c.key === k)?.name ?? []);
  const leading = plan.actions.filter((a) => a.after === chapter - 1);
  const actor = plan.telling?.mode === "alternating" && plan.telling.viewpoints[1] && chapter % 2 === 0 ? [plan.telling.viewpoints[1].name] : [];
  const always = [protagonist, ...actor];
  const every = leading.length ? act.present.concat(leading.map((a) => a.present).reduce((x, y) => x.filter((k) => y.includes(k)))) : act.present;
  return {
    certain: new Set([...always, ...named(every)]),
    possible: new Set([...always, ...named([...act.present, ...leading.flatMap((a) => a.present)])]),
  };
}

const textsOf = (plan: StoryPlan, chapter: number, ref: CoverRef): string[] => {
  if (ref.kind === "beat") return plan.acts[chapter - 1]?.beats[ref.index] ? [plan.acts[chapter - 1].beats[ref.index]] : [];
  if (ref.kind === "reveal") return plan.threads.flatMap((t) => t.reveals.filter((r) => r.key === ref.key).map((r) => r.text));
  return plan.actions.filter((a) => a.after === chapter - 1).map((a) => a.outcome);
};

const sameRef = (a: CoverRef, b: CoverRef) => JSON.stringify(a) === JSON.stringify(b);
const refName = (ref: CoverRef) => (ref.kind === "outcome" ? "the chapter's opening outcome" : ref.kind === "beat" ? `beat ${ref.index + 1}` : `the reveal "${ref.key}"`);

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
      if (teller.howTheyKnow === "told-by") {
        if (!teller.source) problems.push(`${n}: a teller who was told names who told them`);
        else if (!known(teller.source)) problems.push(`${n}: "${teller.source}", who told ${teller.name ?? "the teller"}, is not in the story`);
        else if (teller.kind !== "frame" && teller.kind !== "protagonist") {
          // They met: on stage together in this chapter or an earlier one.
          const met = Array.from({ length: ct.chapter }, (_, c) => scene(plan, protagonist, c + 1).possible).some((s) => onStage(teller.name ?? "", s) && onStage(teller.source!, s));
          if (!met) problems.push(`${n}: "${teller.name}" was told by "${teller.source}", whom no chapter up to ${ct.chapter} puts on stage with them`);
        }
      }
      if (teller.howTheyKnow === "read") {
        const have = [
          ...plan.acts.slice(0, ct.chapter).flatMap((a) => a.beats),
          ...plan.actions.filter((a) => a.after < ct.chapter).map((a) => a.outcome),
          ...plan.threads.flatMap((t) => t.reveals.map((r) => r.text)),
          ...plan.cast.map((c) => c.sheet),
        ];
        if (!teller.source) problems.push(`${n}: a teller who read it names the document`);
        else if (!have.some((t) => sharesWord(teller.source!, t))) problems.push(`${n}: the document "${teller.source}" is nowhere in the story up to chapter ${ct.chapter}`);
      }
      if (form === "diary" && teller.kind === "frame") problems.push(`${n}: a diary is written by someone in the story, not a frame voice`);

      // What they could know: each item the section lands.
      const section_ = ct.sections[i];
      for (const ref of section_?.covers ?? []) {
        if (teller.howTheyKnow === "omniscient") continue;
        const closed = ct.closed.find((c) => sameRef(c.item, ref));
        const speaker = teller.kind === "protagonist" ? "protagonist" : (member?.key ?? "");
        const holds = (who: string | null) => {
          if (!closed) return true;
          const key = who === null ? "" : sameName(who, protagonist) ? "protagonist" : (plan.cast.find((c) => sameName(c.name, who))?.key ?? "");
          return closed.knownTo.includes(key);
        };
        if (teller.howTheyKnow === "witnessed" && closed && !closed.knownTo.includes(speaker)) problems.push(`${n}: ${teller.name ?? "the protagonist"} could not have known ${refName(ref)}: it happened where only ${closed.knownTo.join(", ")} could know it`);
        if (teller.howTheyKnow === "told-by" && teller.source && !holds(teller.source)) problems.push(`${n}: ${teller.source}, who told ${teller.name ?? "the teller"}, could not have known ${refName(ref)}`);
        if (teller.howTheyKnow === "read" && teller.source && !textsOf(plan, ct.chapter, ref).some((t) => sharesWord(teller.source!, t))) problems.push(`${n}: ${refName(ref)} is not in "${teller.source}", the document ${teller.name ?? "the teller"} read`);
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
 * How a story is begun, from what the reader asked on the edition page (C9): the person and the narration settings every
 * new story records, so it is written under the telling profile. Null when the plan cannot be told that way: a teller
 * the plan does not allow (tellerOptions), an author no pack has. A teller other than the protagonist tells in the
 * first person, so a person the reader asked for is then not theirs to choose.
 */
export function narrationToBegin(
  plan: Pick<StoryPlan, "cast" | "threads" | "telling" | "acts">,
  asked: NarrationTerms | undefined,
): { person: "second" | "third"; narration: NarrationSettings } | null {
  const teller = asked?.teller ?? DEFAULT_NARRATION.teller;
  if (!tellerOptions(plan).some((o) => o.kind === teller.kind && (o.name ?? null) === (teller.name ?? null))) return null;
  const author = asked?.author ? getPack("author", asked.author) : getPack("author", WORLD_VOICE.id, WORLD_VOICE.version);
  if (!author) return null;
  const own = plan.telling?.person ?? "third";
  return {
    person: teller.kind === "protagonist" ? (asked?.person ?? own) : own,
    narration: { tense: asked?.tense ?? DEFAULT_NARRATION.tense, teller: { kind: teller.kind, name: teller.name ?? null }, author: { id: author.id, version: author.version } },
  };
}
