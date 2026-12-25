// The parts of a story plan that plan version 2 (the whodunit planning form, plan-v2.ts) and version 3 (plan.ts) share:
// the cast, the chapters, how the story is told, the cover. PlannerAct is the strict answer shape; stored Act keeps its
// newer throughline and turns optional so earlier plans still parse.
import { z } from "zod";
import { AXES } from "@/src/world/operations";

/** The most chapters a plan has. */
export const MAX_CHAPTERS = 24;

export const key = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/, "a short lowercase key, such as hurd or green-ink");
export const line = z.string().trim().min(1).max(600);
export const lines = z.array(line);

/** The protagonist's want, personal stake, opposition and change within one chapter. */
export const ProtagonistThroughline = z.object({
  want: line,
  personalStake: line,
  opposition: line,
  change: line,
});
export type ProtagonistThroughline = z.infer<typeof ProtagonistThroughline>;

/** An event in a chapter and how it changes the protagonist's situation. */
export const PlotTurn = z.object({
  event: line,
  situationChange: line,
  viewpointWant: line,
  obstacle: line,
  /** What the viewpoint tries because of the obstacle; absent on plans made before causal turns. */
  attempt: line.optional(),
  /** The new difficulty or choice created by the attempt; absent on plans made before causal turns. */
  problemCreated: line.optional(),
  characterSubtext: z.array(z.object({
    character: z.string().trim().min(1).max(80),
    wantOrSuspicion: line,
  })),
});
export type PlotTurn = z.infer<typeof PlotTurn>;
const LegacyPlotTurn = PlotTurn.omit({ attempt: true, problemCreated: true });
const CraftPlotTurn = PlotTurn.extend({ attempt: line, problemCreated: line });

export const CastMember = z.object({
  key,
  name: z.string().trim().min(1).max(80),
  /** What the reader may know of them: "a solicitor's clerk". Never their plot role. */
  part: z.string().trim().min(1).max(120),
  /** Appearance, manner, wants, how they speak. Public only: no secrets. */
  sheet: z.string().trim().min(1).max(1200),
  /** The world entity this character is, or null for someone invented for this story. */
  worldName: z.string().nullable(),
  age: z.enum(["adult", "minor", "unknown"]),
});

/** The planner's inferred, gendered pronoun form for the protagonist. */
export const InferredPronouns = z.enum(["he/him", "she/her"]).describe("he/him or she/her, chosen from the protagonist's name and forms of address in the story");

/**
 * What a newer planner answer says of the protagonist and of each cast member. Each defaults to null, so an answer without it
 * still reads; a null is left out of the plan (withoutNullPeople).
 */
export const PlannedHero = z
  .object({
    pronouns: InferredPronouns,
    standing: line.describe("Why they are present in this story and what has put them here, in terms the public line does not already give"),
    fear: line.describe("What they are most afraid of in this story, concretely"),
  })
  .nullable()
  .default(null);

/** The prior model-answer shape, kept for stored prompt versions that allowed any pronoun string. */
export const LegacyPlannedHero = z
  .object({
    pronouns: z.string().trim().min(1).max(40).describe("he/him, she/her or they/them, as the book or the telling implies"),
    standing: line.describe("Why they are present in this story and what has put them here, in terms the public line does not already give"),
    fear: line.describe("What they are most afraid of in this story, concretely"),
  })
  .nullable()
  .default(null);

/** The stronger protagonist contract used only by the unreleased fiction-craft packs. */
export const PlannedHeroCraft = z
  .object({
    pronouns: InferredPronouns,
    standing: line.describe("Why they are present in this story and what has put them here, in terms the public line does not already give"),
    externalWant: line.describe("What they concretely want to achieve in this story"),
    personalWant: line.describe("What they privately want from the people or life involved"),
    fear: line.describe("What they are most afraid of losing or facing in this story"),
    thingAtRisk: line.describe("The specific thing the protagonist stands to lose in this story"),
    whyItMatters: line.describe("Why losing that specific thing matters personally to the protagonist"),
    contradiction: line.describe("A specific weakness shown as a contradictory action pattern: the gap between what they want or claim and what they do when afraid"),
    vulnerability: line.describe("A concrete exposure or need that can make their choices costly"),
    speech: line.describe("Two or three habits of how they talk that no one else in the story has"),
  })
  .nullable()
  .default(null);

export const PlannedPerson = CastMember.extend({
  speech: z.string().trim().min(1).max(400).nullable().default(null),
  agenda: line.nullable().default(null),
});

type NullablePerson = { speech?: string | null; agenda?: string | null };
type Present<T> = Omit<T, "speech" | "agenda"> & { speech?: string; agenda?: string };

export const withoutNullPeople = <T extends NullablePerson>({ speech, agenda, ...member }: T): Present<T> =>
  ({ ...member, ...(speech ? { speech } : {}), ...(agenda ? { agenda } : {}) }) as Present<T>;

/** A stretch of chapters with one purpose in the story, written by the planner and used by the director for pacing. */
export const Part = z.object({
  title: z.string().trim().min(1).max(80),
  /** The chapter it begins at and the chapter it ends with. */
  from: z.number().int().min(1).max(MAX_CHAPTERS),
  to: z.number().int().min(1).max(MAX_CHAPTERS),
  /** What the part is for, as story: what turns in it, so the director can tighten or rest. */
  purpose: z.string().trim().min(1).max(300),
});
export type Part = z.infer<typeof Part>;

/** A deed is what the protagonist does or says ("Agnes keeps the letter to herself"); a course is where the story goes ("Follow Tench to the docks"). */
export const ACTION_KINDS = ["deed", "course"] as const;

/**
 * One chapter's plan. A plan has one per chapter (three for a short story, about ten for a medium one, about twenty for
 * a novel), in order, grouped into `parts` for pacing. The name is the plan's old one: a short story's chapters were its acts.
 */
export const Act = z.object({
  number: z.number().int().min(1).max(MAX_CHAPTERS),
  place: line,
  time: line,
  /** Cast keys on stage, besides the protagonist. */
  present: z.array(key),
  /** Beats that land in this chapter whatever was chosen. */
  beats: lines,
  /** The protagonist's chapter-long through-line. Absent on older stored plans. */
  throughline: ProtagonistThroughline.optional(),
  /** Situation-changing plot turns, one for each beat. Absent on older stored plans. */
  turns: z.array(PlotTurn).optional(),
  /** What this chapter must not show, besides the fixed secrets. */
  mustNot: lines,
  /** What the last paragraph lands on. Null for chapter 3, which ends the story. */
  hook: line.nullable(),
});

/** What new planners return: turns are canonical; the engine's legacy beats are derived from their events. */
export const PlannerAct = Act.omit({ beats: true, throughline: true, turns: true }).extend({
  throughline: ProtagonistThroughline,
  turns: z.array(LegacyPlotTurn).min(1),
});
export type PlannerAct = z.infer<typeof PlannerAct>;

/** The unreleased fiction-craft planner writes a causal attempt and resulting problem for each turn. */
export const PlannerActCraft = Act.omit({ beats: true, throughline: true, turns: true }).extend({
  throughline: ProtagonistThroughline,
  turns: z.array(CraftPlotTurn).min(1),
});

/** Keeps the engine's chapter shape, deriving beats from turns when a new answer omits them. */
export const withLegacyBeats = (act: PlannerAct | z.infer<typeof Act>): z.infer<typeof Act> => ({
  ...act,
  beats: "beats" in act ? act.beats : act.turns.map((turn) => turn.event),
});

/** The days of the week a deadline may name, as a chapter's beat states them. */
export const Weekday = z.enum(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]);
export type Weekday = z.infer<typeof Weekday>;

/**
 * An act with the day the story needs something done by: a weekday one of its beats names, exactly as the beat states it,
 * or null. A plan stored before the field has none. The weekday must be a beat's own, so no day is invented.
 */
export const DatedAct = Act.extend({ deadline: Weekday.nullish() }).refine((act) => act.deadline == null || act.beats.some((b) => b.includes(act.deadline!)), "the deadline's weekday is named by none of the chapter's beats");

/** Every ending closes the story and tells the truth; they differ in what it cost and where it leaves the protagonist. */
export const ENDING_KINDS = ["hopeful", "bittersweet", "dark"] as const;
export type EndingKind = (typeof ENDING_KINDS)[number];

/** The kind of wrong at the centre of a story, and where the thing it turns on was kept: what planners vary from plan to plan. */
export const CRIME_KINDS = ["theft", "forgery", "fraud", "blackmail", "arson-or-damage", "poisoning", "disappearance", "impersonation", "smuggling", "sabotage"] as const;
export const HIDING_PLACES = ["locked-furniture", "on-a-person", "another-building", "in-plain-sight", "destroyed-or-altered", "passed-to-someone", "outdoors", "not-applicable"] as const;

export const Signature = z.object({
  crime: z.enum(CRIME_KINDS).describe("The kind of wrong the story turns on"),
  hiding: z.enum(HIDING_PLACES).describe("Where the stolen, forged or hidden thing was kept; not-applicable if nothing was"),
});

/**
 * How a story is told, as plan data, so nothing downstream assumes one protagonist. The first viewpoint is always the
 * protagonist, whose story it is. Each mode is a technique the plan chooses (owner, 9 December 2026):
 * - close: close on the protagonist, in the third person, every chapter.
 * - alternating: by turns through two people, the protagonist and a second viewpoint from the cast, chapter by chapter,
 *   the protagonist first.
 * - narrator: told in the first person by a narrator from the cast who is there in every chapter and watches the
 *   protagonist act ("Told by Dr. Hale").
 * - time-jumps: close on the protagonist, each chapter at its own time, with the years between named by `span`.
 * The writer, the director and the choices follow the plan, not the reverse.
 */
export const TELLING_MODES = ["close", "alternating", "narrator", "time-jumps"] as const;
export type TellingMode = (typeof TELLING_MODES)[number];

export const Viewpoint = z.object({
  name: z.string().trim().min(1).max(80),
  /** A line on who they are, public: it is on the back cover and reaches the writer as the protagonist's description. */
  about: z.string().trim().min(1).max(400),
});

const tellingShape = {
  mode: z.enum(TELLING_MODES),
  /** The protagonist first; then, for alternating, the second viewpoint, and for narrator, the narrator, each a cast member. */
  viewpoints: z.array(Viewpoint).min(1).max(4),
  person: z.enum(["second", "third"]),
};
/** For time-jumps, how long the story spans, as the cover says it ("Across twenty years"); null for the other modes. */
const Span = z.string().trim().min(1).max(60).nullable();
export const Telling = z.object({ ...tellingShape, span: Span.optional() });
export type Telling = z.infer<typeof Telling>;
/** What the planner returns: the same, with span required. */
export const PlannedTelling = z.object({ ...tellingShape, span: Span });

/** The line readers see for how a story is told: "Through Agnes Pell’s eyes". The one place that words it. */
export function tellingLine(telling: Telling): string {
  const [first, second] = telling.viewpoints;
  switch (telling.mode) {
    case "close":
      return `Through ${first.name}’s eyes`;
    case "alternating":
      return `By turns, through ${first.name} and ${second?.name ?? "another"}`;
    case "narrator":
      return `Told by ${second?.name ?? "a narrator"}`;
    case "time-jumps":
      return `${telling.span ?? "Across the years"}, through ${first.name}’s eyes`;
  }
}

/**
 * Who acts in a chapter: whose eyes it is seen through in alternating mode, the protagonist otherwise. The choice at the
 * end of a chapter belongs to whoever acts in the chapter it leads to, so the reader decides what that person does.
 */
export function actorOf(telling: Telling | null, protagonist: string, chapter: number): string {
  if (telling?.mode === "alternating" && telling.viewpoints[1] && chapter % 2 === 0) return telling.viewpoints[1].name;
  return protagonist;
}

/** Who tells a chapter in the first person, or null when it is told in the third: the narrator in narrator mode. */
export const tellerOf = (telling: Telling | null): string | null => (telling?.mode === "narrator" ? (telling.viewpoints[1]?.name ?? null) : null);

/** How one cast member stands toward another in the book: the latest word on each axis, and the moment behind it. */
export const Bond = z.object({
  from: key,
  toward: key,
  standings: z.array(z.object({ axis: z.enum(AXES), word: z.string().trim().min(1).max(40) })).min(1),
  moment: z.string().trim().max(300),
});
export type Bond = z.infer<typeof Bond>;

export const BookMaterial = z.object({
  bonds: z.array(Bond).max(60),
  /** For each cast member from the world, the book's own sheet as the writer is given it: public fields only. */
  notes: z.array(z.object({ key, note: z.string().trim().min(1).max(1200) })).max(8),
});
export type BookMaterial = z.infer<typeof BookMaterial>;

/** What is at stake, in one line. */
export const Stakes = line;
/** The back-cover paragraph. */
export const Blurb = z.string().trim().min(1).max(900);

const WARNING = /\b(?:risk(?:s|ing|y)?|danger(?:ous)?|costs?|costing|(?:may|might|could) lose|if (?:you|s?he|they|I) (?:are|is|am|were|was) wrong)\b/i;
/** Whether a choice's label states a risk or a cost: a choice is a moment of the story, and what it costs is felt later. */
export const warns = (label: string) => WARNING.test(label);
