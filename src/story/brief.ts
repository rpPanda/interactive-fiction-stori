import { z } from "zod";
import { BriefSection, ItemRef } from "./plan-telling";
import { PlotTurn, ProtagonistThroughline, Weekday } from "./plan-parts";

/**
 * One scene of a chapter written in scenes (src/story/scenes.ts): what it lands, who is on stage and how long it runs. The must,
 * should and may items are the chapter's own, named by their place in its lists (counted from 0); the chapter's hook belongs to the
 * last scene alone, and the first scene is the one that opens the chapter.
 */
export const SceneBrief = z.object({
  number: z.number().int().positive(),
  /** With sections: the one it is in (counted from 1), whose voice sheet it is written in. A section never ends inside a scene. */
  section: z.number().int().positive().optional(),
  /** Who is on stage: the people the earlier scenes brought on, and those this one does. */
  present: z.array(z.string()).min(1),
  /** The protagonist's situation-changing turns this scene lands; absent from stories begun before the through-line. */
  turns: z.array(PlotTurn).optional(),
  must: z.array(z.number().int().nonnegative()),
  should: z.array(z.number().int().nonnegative()),
  may: z.array(z.number().int().nonnegative()),
  wordRange: z.object({ min: z.number().int().positive(), max: z.number().int().positive() }),
});
export type SceneBrief = z.infer<typeof SceneBrief>;

/**
 * The brief is the plot's contract with the telling (plan/story-creator.md, "The brief is the contract"); the writer is also given
 * the plan's cast sheets, places, voice passages and the story so far (telling/context.ts).
 * must: has to land. should: a callback or character moment. may: colour. mustNot: never on the page, not even hinted.
 */
export const Brief = z.object({
  chapter: z.object({ number: z.number().int().positive(), of: z.number().int().positive() }),
  /** The part of a longer story this chapter belongs to, for pacing; absent in a short story. */
  part: z.object({ title: z.string(), number: z.number().int().positive(), of: z.number().int().positive(), purpose: z.string() }).optional(),
  /** How the pack's pacing profile asks this chapter to go: tighten or rest. Absent where it asks neither, and in every story begun before the director recorded it. */
  pace: z.enum(["tighten", "rest"]).optional(),
  setting: z.object({ place: z.string(), time: z.string() }),
  /** Names as the character sheets give them. Only these characters are on stage. */
  present: z.array(z.string()).min(1),
  /** The protagonist's want, stake, opposition and change, with the story stakes and chapter turns. */
  protagonist: z
    .object({
      name: z.string().min(1),
      stakes: z.string().min(1),
      throughline: ProtagonistThroughline,
      turns: z.array(PlotTurn).min(1),
      /** The protagonist as a person, where the plan says it (planner-fill.ts). */
      pronouns: z.string().min(1).optional(),
      standing: z.string().min(1).optional(),
      externalWant: z.string().min(1).optional(),
      personalWant: z.string().min(1).optional(),
      fear: z.string().min(1).optional(),
      thingAtRisk: z.string().min(1).optional(),
      whyItMatters: z.string().min(1).optional(),
      contradiction: z.string().min(1).optional(),
      vulnerability: z.string().min(1).optional(),
      speech: z.string().min(1).optional(),
    })
    .optional(),
  must: z.array(z.string()).min(1),
  should: z.array(z.string()),
  may: z.array(z.string()),
  mustNot: z.array(z.string()),
  /** What the last paragraph lands on. */
  hook: z.string(),
  /** The middle of the range, which stands for the length where a single number is wanted. */
  targetWords: z.number().int().positive(),
  /** The length wanted, from the playbook; briefs stored before it was added have only targetWords. */
  wordRange: z.object({ min: z.number().int().positive(), max: z.number().int().positive() }).optional(),
  /** The weekday the story needs something done by, which a beat of this chapter names; absent where none is named. */
  deadline: Weekday.optional(),
  /**
   * Where the chapter changes teller, form or author inside itself (plan/book-engine/c-author-and-narrator.md, C2): each
   * section's telling, the must items it lands and who knows what it tells. Absent in a chapter told one way throughout,
   * which is every chapter of a story begun before sections.
   */
  sections: z.array(BriefSection).min(1).optional(),
  /** With sections: what each must item is (the action's outcome, a beat, a reveal, anything else), in the order of `must`, so each can be checked against its section's teller. */
  items: z.array(ItemRef).optional(),
  /** The chapter split into scenes for a story begun with the scene-by-scene form of SCENES_VERSION. Absent when written as one piece. */
  scenes: z.array(SceneBrief).min(2).optional(),
});
export type Brief = z.infer<typeof Brief>;

export const Narration = z.object({
  person: z.enum(["second", "third"]),
  tense: z.enum(["past", "present"]),
  /** Whose head the telling stays in. */
  focus: z.string(),
  /** A narrator who tells the story in the first person and watches `focus` act; absent when the story is told from inside. */
  teller: z.string().nullable().optional(),
});
export type Narration = z.infer<typeof Narration>;
