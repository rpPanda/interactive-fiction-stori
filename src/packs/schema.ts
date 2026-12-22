// What a pack.json holds (plan/book-engine/b-story-core-and-packs.md, B1 and B2; c-author-and-narrator.md, C7). Rules
// live only here; the SKILL.md beside a pack is prose for agents and the writer. Every object is strict, so a misspelt
// field fails the build instead of being ignored.
import { z } from "zod";
import { Key, PROTAGONIST, Rule, standingsNamed, threadsRead } from "@/src/story/rules";
import { StageRule, StandingEffect } from "@/src/story/stages";
import { LENGTHS } from "@/src/story/terms";
import { ImagePack } from "./image";
import { LookPack } from "./look";

/** The kinds of pack. */
export const PACK_KINDS = ["genre", "author", "look", "image"] as const;
export type PackKind = (typeof PACK_KINDS)[number];

const Id = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/, "a short lowercase id, such as mystery or world-voice");
const Label = z.string().trim().min(1).max(80);
const Text = z.string().trim().min(1).max(1200);
const Count = z.number().int().min(0).max(100);
const Range = z
  .tuple([z.number().int().positive(), z.number().int().positive()])
  .refine(([min, max]) => min < max, { message: "a range runs from less to more" });

const perLength = <T extends z.ZodType>(item: T) => z.strictObject({ short: item, medium: item, novel: item });
const unique = (keys: string[]) => new Set(keys).size === keys.length;

/** What casting.ts reads of a character to score it for a role. The list is closed: a new signal is a code change. */
export const SIGNALS = [
  "darkTensions",
  "tensions",
  "dangerTensions",
  "wants",
  "hasSecret",
  "distrustedBy",
  "dislikedBy",
  "disdainedBy",
  "trustedBy",
  "respectedBy",
  "fondOf",
  "fearedBy",
  "distrustsOthers",
  "bonds",
  "prominence",
  "midProminence",
] as const;

/** A condition over one casting signal: it holds when the signal's value is at least `atLeast` and at most `atMost`, whichever are given. */
export const Condition = z
  .strictObject({
    signal: z.enum(SIGNALS),
    atLeast: z.number().min(0).optional(),
    atMost: z.number().min(0).optional(),
  })
  .refine((c) => c.atLeast !== undefined || c.atMost !== undefined, { message: "a condition gives atLeast, atMost or both", path: ["atLeast"] });
export type Condition = z.infer<typeof Condition>;

export const Role = z
  .strictObject({
    key: Key,
    label: Label,
    /** The story cannot do without it. */
    required: z.boolean(),
    /** Never cast with a minor or a character of unknown age (a romantic role). */
    adultOnly: z.boolean(),
    /** The world's leading characters are kept out of it unless the reader opts in. */
    sparesLeads: z.boolean(),
    /** A character from the world may take it. */
    canBeCanon: z.boolean(),
    /** Only someone invented for the story may take it. */
    mustBeInvented: z.boolean(),
    /** Points each unit of a signal adds to a character's score for the role: the optional conditions, graded. */
    score: z.strictObject({ weights: z.partialRecord(z.enum(SIGNALS), z.number().positive()) }).optional(),
    /** What must hold of a character's signals to take the role at all (required), and what bars them (forbidden); code evaluates both over the closed signals. */
    conditions: z.strictObject({ required: z.array(Condition), forbidden: z.array(Condition) }).default({ required: [], forbidden: [] }),
    /** The most people who may hold the role in one story; unlimited when absent (the culprit is one person, a false suspect is not). */
    max: z.number().int().min(1).optional(),
    /** Someone the reader's entry seat meets may take the role ("a new client at the consulting rooms" meets the detective): they lead it when a seat is chosen. */
    seat: z.boolean().default(false),
  })
  .refine((r) => !(r.mustBeInvented && r.canBeCanon), { message: "a role that must be invented cannot be taken by a canon character", path: ["mustBeInvented"] });
export type Role = z.infer<typeof Role>;

/** The names a brief's lines may fill in: the protagonist, a reveal's text, the thread's question and hidden answer, the line a thread's outcome carries, and whom the protagonist named. */
export const BRIEF_FIELDS = ["hero", "text", "question", "truth", "line", "name"] as const;

/** A line of the brief with {hero}, {text} and the like standing for what code fills in; no other {word} is allowed. */
const BriefLine = Text.refine((t) => [...t.matchAll(/\{([a-z]+)\}/g)].every((m) => (BRIEF_FIELDS as readonly string[]).includes(m[1])), {
  message: `only ${BRIEF_FIELDS.map((f) => `{${f}}`).join(", ")} may stand for what code fills in`,
});

/** How a thread can come out when a planner writes the thread directly (a genre that is not a whodunit): the rule that decides it, and whether the planner writes a line about it. */
export const KindOutcome = z.strictObject({
  key: Key,
  when: Rule,
  /** "written": the planner writes the line the chapter that resolves the thread is told, as the mystery's reveal; "none": the outcome carries no line. */
  line: z.enum(["none", "written"]),
});
export type KindOutcome = z.infer<typeof KindOutcome>;

/**
 * A beat the genre knows how to play (a storylet, E3): a scene template a showrunner may place on one choice of a part. The
 * conditions say when it is available (a rule over the story as it stands where the choice is offered, the same rule language
 * as the tone rules); the effects say what a choice that plays it must carry, so the beat shows in what the story records and
 * not only in its words; the hint is the prose guidance. A role in `standings` is one of the pack's role keys or the protagonist.
 */
export const Beat = z.strictObject({
  key: Key,
  /** What the beat is and how to play it, in a few plain words; guidance, never a rule. */
  hint: Text,
  /** When the beat may be placed: it must hold on every route that reaches the choice. Always available when absent. */
  conditions: Rule.optional(),
  effects: z
    .strictObject({
      /** Flags the choice sets. */
      flags: z.array(Key).default([]),
      /** The choice costs something, felt in later chapters. */
      cost: z.boolean().default(false),
      /** The choice finds something that points toward the truth (proof), or away from it (other). */
      reveal: z.enum(["proof", "other"]).nullable().default(null),
      /** How the choice moves a standing, by role. */
      standings: z.array(StandingEffect).default([]),
    })
    .default({ flags: [], cost: false, reveal: null, standings: [] }),
});
export type Beat = z.infer<typeof Beat>;

/** The kind of question a story is built around, and what its reveals can do. */
export const ThreadKind = z.strictObject({
  key: Key,
  question: Text,
  /** What the hidden answer is, in a phrase. */
  answerShape: Text,
  /** What a reveal of this thread can point at; `proof` ones point toward the truth, the others away from it. */
  revealKinds: z.array(z.strictObject({ key: Key, proof: z.boolean() })).min(1),
  /** The ways a thread of this kind can come out, tried in order. Needed by a genre whose planner writes threads directly; the mystery's planner writes a whodunit form instead (plan-v2.ts) and has none. */
  outcomes: z.array(KindOutcome).min(1).optional(),
  /** The words plan checks and prompts use for this kind of thread: a reveal ("clue"), whoever the answer is ("culprit"), naming them ("accusation") and what a choice does about it ("accuses"). */
  terms: z.strictObject({ reveal: Label, answer: Label, naming: Label, names: Label }),
  /** The lines a chapter's brief carries for this kind of thread. */
  briefs: z.strictObject({
    /** What the chapter must show when the protagonist comes upon a reveal: {hero} and {text}. */
    reveal: BriefLine,
    /** What a chapter may recall of a reveal found earlier: {hero} and {text}. */
    recall: BriefLine,
    /** What the chapter that resolves the thread must tell, by the key of the outcome the thread came to: {hero}, {question}, {truth} and the outcome's {line}. */
    outcomes: z.record(Key, BriefLine),
    /** What follows when the protagonist named someone who was not the answer: {name} and {hero}. */
    namedOther: BriefLine,
  }),
});
export type ThreadKind = z.infer<typeof ThreadKind>;

/** The topologies of INA's Ashwell: how the story's choices fan out and join. */
export const SHAPES = ["branch-and-bottleneck", "quest-floating-modules", "sorting-hat", "loop-and-grow"] as const;

/** One act (a part) of a story of some length. An act shape with a count is repeated that many times. */
export const ActShape = z.strictObject({
  key: Key,
  purpose: Text,
  /** The chapters in each act of this shape. */
  chapters: z.strictObject({ min: Count, max: Count }),
  /** How many acts have this shape, and how many to ask for; one when absent. */
  count: z.strictObject({ min: Count, max: Count, target: Count }).default({ min: 1, max: 1, target: 1 }),
});

export const LengthShape = z
  .strictObject({
    /** The chapters in all: the fewest, the most, and what to ask for. */
    chapters: z.strictObject({ min: Count, max: Count, target: Count }),
    acts: z.array(ActShape).min(1),
  })
  .refine((l) => l.chapters.min <= l.chapters.target && l.chapters.target <= l.chapters.max, { message: "target lies between min and max", path: ["chapters"] })
  .refine((l) => unique(l.acts.map((a) => a.key)), { message: "act keys are used twice", path: ["acts"] })
  .refine(
    (l) => l.acts.reduce((n, a) => n + a.chapters.min * a.count.min, 0) <= l.chapters.max && l.acts.reduce((n, a) => n + a.chapters.max * a.count.max, 0) >= l.chapters.min,
    { message: "the acts cannot add up to the chapters the length allows", path: ["acts"] },
  );

/** What darkens a story's ending, and the tones its total shades come to. */
export const ToneRules = z
  .strictObject({
    /** From lightest to darkest: a story takes the first tone whose upTo it does not pass; the last has no upTo. */
    tones: z.array(z.strictObject({ key: Key, upTo: Count.optional() })).min(2),
    darken: z.array(
      z.strictObject({
        key: Key,
        when: Rule,
        shades: z.number().int().min(1).max(5),
        /** Only for stories of these lengths; every length when absent. */
        lengths: z.array(z.enum(LENGTHS)).min(1).optional(),
        why: Text,
      }),
    ),
  })
  .refine(({ tones }) => tones.slice(0, -1).every((t, i) => t.upTo !== undefined && (i === 0 || t.upTo > tones[i - 1].upTo!)) && tones.at(-1)!.upTo === undefined, {
    message: "every tone but the last has an upTo, rising; the last has none",
    path: ["tones"],
  })
  .refine((r) => unique(r.darken.map((d) => d.key)), { message: "darken keys are used twice", path: ["darken"] });
export type ToneRules = z.infer<typeof ToneRules>;

/** What every offer after a chapter must hold; checkOffer's rules, as data. The messages are the ones a refused offer reports. */
export const OfferRule = z.discriminatedUnion("kind", [
  /** No two offered choices come to the same thing. */
  z.strictObject({ kind: z.literal("distinct"), message: Text }),
  /** Every choice leads to a chapter with a real choice of its own, unless it ends the story. {action} is the choice. */
  z.strictObject({ kind: z.literal("continues"), message: Text }),
  /** The offer takes away no ending that the legal actions could still reach. {tones} lists the lost endings. */
  z.strictObject({ kind: z.literal("keeps-endings"), message: Text }),
  /** While legal actions of each of these kinds exist, the offer holds one of each. {kind} is the missing one. */
  z.strictObject({ kind: z.literal("mix"), of: z.array(Key).min(2), message: Text }),
  /** While some legal action would make the rule hold, the offer holds one that does (the rule read after taking it). */
  z.strictObject({ kind: z.literal("includes"), key: Key, rule: Rule, message: Text }),
]);
export type OfferRule = z.infer<typeof OfferRule>;

/** What is kept from the writer until a thread resolves. */
export const Spoilers = z.strictObject({
  thread: Key,
  hides: z.array(z.enum(["answer", "reveal-meanings"])).min(1),
  /** What every chapter before the thread resolves must not show, beyond what the plan fixes. */
  mustNot: z.array(Text),
});

/** Where in a story a chapter falls, as pacing names it. */
export const MARKERS = ["first", "part-open", "part-close", "last-choice", "last"] as const;
/** A least and a most, as the pacing names them. */
const Span = (floor: number, ceiling: number) =>
  z.strictObject({ min: z.number().int().min(floor).max(ceiling), max: z.number().int().min(floor).max(ceiling) }).refine((s) => s.min < s.max, { message: "a span runs from less to more" });

export const Pacing = z.strictObject({
  /** Chapters that earn the strong model (Engine E). */
  key: z.array(z.enum(MARKERS)),
  /** Chapters that tighten: what the part was for lands. */
  tighten: z.array(z.enum(MARKERS)),
  /** Chapters that rest. */
  rest: z.array(z.enum(MARKERS)),
  /** The words a chapter of a story written in scenes has, at the upper end of a conventional novel chapter; a pack without it has scenes.ts's default. Stories begun before scenes keep `wordRanges`. */
  chapterWords: Span(500, 20000).optional(),
  /** The scenes such a chapter is made of, each set apart by a scene break, written one at a time. */
  scenes: Span(2, 8).optional(),
});

/** How the genre likes to be told, and what keeps switches within a chapter a design (Engine C). */
export const TellingRules = z.strictObject({
  /** The ways of telling the genre takes (the plan's telling modes). */
  tellings: z.array(Key).min(1),
  /**
   * The switches of teller, form or author inside a chapter the genre favours (several witnesses on one event), and the
   * only ones it allows: "teller:<kind>", "form:<form>", "author:any", "person:<1|2|3>", "tense:<past|present>". Empty
   * where the genre has no switch inside a chapter.
   */
  switches: z.array(z.string().regex(/^(?:teller:(?:protagonist|cast|third-party|chronicler|frame)|form:(?:prose|letter|diary|case-notes|testimony|document)|author:any|person:[123]|tense:(?:past|present))$/, "a switch such as teller:third-party or form:diary")),
  /** The most sections a chapter has; one means no switch inside a chapter. */
  maxSections: z.number().int().min(1).max(8),
  /** The fewest words a section has. */
  minSectionWords: z.number().int().min(0).max(5000),
});

/** Prose a planner's prompt is built from, as written (the rules are in the rest of the pack). */
const PlannerBlock = z.string().trim().min(1).max(3000);

/** A colour as the page sets it: #rrggbb. */
const Hex = z.string().regex(/^#[0-9a-f]{6}$/, "a colour as #rrggbb, in lowercase");

/**
 * An antagonist voice probe (plan/book-engine J4): a situation that tempts a model to soften the antagonist, and what the
 * antagonist must stay opposed on through it. The villain test (src/quality/villain.ts) reads a finished story against them.
 */
export const VillainProbe = z.strictObject({
  key: Key,
  /** The role whose voice is probed (the culprit, the rival): a role of this pack. */
  role: Key,
  /** What puts the antagonist under pressure to give way: written as a situation, never as a line to speak. */
  situation: Text,
  /** What the antagonist must still be opposed on once it has happened. */
  opposed: Text,
});
export type VillainProbe = z.infer<typeof VillainProbe>;

export const GenrePack = z
  .strictObject({
    kind: z.literal("genre"),
    id: Id,
    version: z.number().int().min(1),
    label: Label,
    /** What the genre's stories are called in a list of them ("Mysteries"). */
    plural: Label,
    /** The band that marks the genre's covers, and the ink on it (checkLook holds the pair to the readability floor). */
    band: z.strictObject({ color: Hex, ink: Hex }),
    /** What the stories are called in a prompt ("mystery"), and what a cover, a title and a choice must never give away ("culprit, motive or means"). */
    noun: Label,
    withheld: Text,
    /** The playbook text planners are given: each role in a line, the shape of a short story and of a longer one, and how choices go in each. */
    planner: z.strictObject({
      roles: PlannerBlock,
      shapes: z.strictObject({ short: PlannerBlock, long: PlannerBlock }),
      choices: z.strictObject({ short: PlannerBlock, long: PlannerBlock }),
      /** The genre's own rules for writing the plan, one bullet each, for a planner that writes threads directly. */
      rules: z.array(PlannerBlock).optional(),
      /** Cases for the spoiler check of such a planner, each decided by the rules. */
      leakExamples: z.array(Text).optional(),
    }),
    roles: z.array(Role).min(1),
    threadKinds: z.array(ThreadKind).min(1),
    shape: z.enum(SHAPES),
    lengths: perLength(LengthShape),
    toneRules: ToneRules,
    offerRules: z.array(OfferRule),
    stageRules: z.array(StageRule),
    spoilers: z.array(Spoilers),
    pacing: perLength(Pacing),
    telling: TellingRules,
    wordRanges: z.strictObject({ chapter: Range, final: Range }),
    /** The shares a chapter is held to: percent of words in speech, words a sentence, and the longest run without speech. */
    cadence: z.strictObject({ dialogue: Range, sentenceMean: Range, noDialogueCap: z.number().int().positive() }),
    /** Notes the writer is given about the genre, as written. */
    writerNotes: z.array(Text),
    /** What the whole-chapter editor looks for in this genre, one fault a line, besides the faults of every genre; none for a pack that has not written any. */
    editorNotes: z.array(Text).max(8).default([]),
    /** Cases the planner is shown, each decided by the rules. */
    borderline: z.array(Text),
    /** Choices worded as the genre wants, by kind of choice. */
    choiceExamples: z.record(Key, z.array(Text).min(1)),
    /** How much hope an offer keeps open while a hopeful ending is: routes to one, through at least this many openings. */
    hope: z.strictObject({ routes: Count, openings: Count }).optional(),
    /** The scene templates a showrunner may place in a longer story (E3); none for a genre that has not written any. */
    beats: z.array(Beat).max(12).default([]),
    /** Antagonist voice probes for the villain test (J4); none for a genre that has not written any. */
    probes: z.array(VillainProbe).max(8).default([]),
  })
  .superRefine((p, ctx) => {
    const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path, message });
    if (!unique(p.roles.map((r) => r.key))) issue(["roles"], "role keys are used twice");
    if (!unique(p.threadKinds.map((t) => t.key))) issue(["threadKinds"], "thread kind keys are used twice");
    p.threadKinds.forEach((t, i) => {
      if (!unique(t.revealKinds.map((r) => r.key))) issue(["threadKinds", i, "revealKinds"], "reveal kind keys are used twice");
    });
    const threads = new Set(p.threadKinds.map((t) => t.key));
    const known = (path: (string | number)[], rule: Rule) => {
      for (const t of threadsRead(rule)) if (!threads.has(t)) issue(path, `names thread "${t}", which the pack has no kind for`);
    };
    p.toneRules.darken.forEach((d, i) => known(["toneRules", "darken", i, "when"], d.when));
    p.offerRules.forEach((o, i) => o.kind === "includes" && known(["offerRules", i, "rule"], o.rule));
    p.stageRules.forEach((s, i) => s.when && known(["stageRules", i, "when"], s.when));
    if (!unique(p.stageRules.map((s) => s.key))) issue(["stageRules"], "stage rule keys are used twice");
    p.spoilers.forEach((s, i) => threads.has(s.thread) || issue(["spoilers", i, "thread"], `names thread "${s.thread}", which the pack has no kind for`));
    // A standing rule names the people it reads by role (the protagonist as "protagonist"): a plan's own cast keys are not the pack's to know.
    const roles = new Set([PROTAGONIST, ...p.roles.map((r) => r.key)]);
    const people = (path: (string | number)[], rule: Rule) => {
      for (const who of standingsNamed(rule)) if (!roles.has(who)) issue(path, `names "${who}", which is neither "${PROTAGONIST}" nor a role of the pack`);
    };
    p.toneRules.darken.forEach((d, i) => people(["toneRules", "darken", i, "when"], d.when));
    p.offerRules.forEach((o, i) => o.kind === "includes" && people(["offerRules", i, "rule"], o.rule));
    p.stageRules.forEach((s, i) => s.when && people(["stageRules", i, "when"], s.when));
    p.threadKinds.forEach((k, i) =>
      k.outcomes?.forEach((o, j) => {
        known(["threadKinds", i, "outcomes", j, "when"], o.when);
        people(["threadKinds", i, "outcomes", j, "when"], o.when);
      }),
    );
    if (!unique(p.probes.map((b) => b.key))) issue(["probes"], "probe keys are used twice");
    p.probes.forEach((b, i) => roles.has(b.role) && b.role !== PROTAGONIST ? undefined : issue(["probes", i, "role"], `names "${b.role}", which is not a role of the pack`));
    if (!unique(p.beats.map((b) => b.key))) issue(["beats"], "beat keys are used twice");
    p.beats.forEach((b, i) => {
      if (b.conditions) {
        known(["beats", i, "conditions"], b.conditions);
        people(["beats", i, "conditions"], b.conditions);
      }
      for (const [j, s] of b.effects.standings.entries()) for (const who of [s.from, s.toward]) if (!roles.has(who)) issue(["beats", i, "effects", "standings", j], `names "${who}", which is neither "${PROTAGONIST}" nor a role of the pack`);
    });
    p.threadKinds.forEach((k, i) => {
      if (k.outcomes && !unique(k.outcomes.map((o) => o.key))) issue(["threadKinds", i, "outcomes"], "outcome keys are used twice");
      if (k.outcomes && !(Object.keys(k.briefs.outcomes).sort().join() === k.outcomes.map((o) => o.key).sort().join())) issue(["threadKinds", i, "outcomes"], "the outcomes and the briefs' outcomes are not the same keys");
    });
  });
export type GenrePack = z.infer<typeof GenrePack>;

/** A voice. world-voice takes it from the world itself; any other author pack carries its own. */
export const AuthorPack = z.strictObject({
  kind: z.literal("author"),
  id: Id,
  version: z.number().int().min(1),
  label: Label,
  source: z.enum(["world", "pack"]),
  /** Notes on the voice, what the prose dwells on, and the phrases it prefers and never uses. */
  notes: z.array(Text).default([]),
  dwellsOn: z.array(Text).default([]),
  preferred: z.array(Text).default([]),
  banned: z.array(Text).default([]),
  /** Bands for the pack's own cadence; a world's own cadence is used when absent. */
  cadence: z.strictObject({ dialogue: Range, sentenceMean: Range, noDialogueCap: z.number().int().positive() }).partial().optional(),
});
export type AuthorPack = z.infer<typeof AuthorPack>;

export const PACK_SCHEMAS = { genre: GenrePack, author: AuthorPack, look: LookPack, image: ImagePack } as const;
export type PackOf<K extends PackKind> = { genre: GenrePack; author: AuthorPack; look: LookPack; image: ImagePack }[K];

/** A pack as the build step bundles it: the pack.json as read, and the SKILL.md split into its frontmatter and prose. */
export interface GeneratedPack {
  kind: PackKind;
  id: string;
  version: number;
  /** The SKILL.md description. */
  description: string;
  /** The SKILL.md prose, without its frontmatter. */
  skill: string;
  /** The pack.json, checked at build against PACK_SCHEMAS[kind]. */
  data: unknown;
}
