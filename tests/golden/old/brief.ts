// FROZEN with the engine beside it (tests/golden/old): src/story/brief.ts as it was at a08986a, so the Brief this baseline writes cannot move with the production type.
import { z } from "zod";

/**
 * The brief is the plot's contract with the telling (plan/story-creator.md, "The brief is the contract"); the writer is also given
 * the plan's cast sheets, places, voice passages and the story so far (telling/context.ts).
 * must: has to land. should: a callback or character moment. may: colour. mustNot: never on the page, not even hinted.
 */
export const Brief = z.object({
  chapter: z.object({ number: z.number().int().positive(), of: z.number().int().positive() }),
  /** The part of a longer story this chapter belongs to, for pacing; absent in a short story. */
  part: z.object({ title: z.string(), number: z.number().int().positive(), of: z.number().int().positive(), purpose: z.string() }).optional(),
  setting: z.object({ place: z.string(), time: z.string() }),
  /** Names as the character sheets give them. Only these characters are on stage. */
  present: z.array(z.string()).min(1),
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
