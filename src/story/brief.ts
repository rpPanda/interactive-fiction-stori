import { z } from "zod";
import { BriefSection, ItemRef } from "./plan-telling";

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
  /**
   * Where the chapter changes teller, form or author inside itself (plan/book-engine/c-author-and-narrator.md, C2): each
   * section's telling, the must items it lands and who knows what it tells. Absent in a chapter told one way throughout,
   * which is every chapter of a story begun before sections.
   */
  sections: z.array(BriefSection).min(1).optional(),
  /** With sections: what each must item is (the action's outcome, a beat, a reveal, anything else), in the order of `must`, so each can be checked against its section's teller. */
  items: z.array(ItemRef).optional(),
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
