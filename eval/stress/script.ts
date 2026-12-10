// The S2 stress run's script: a long episodic chronicle, made once by a model and kept as a fixture, so every run
// writes the same 100 chapters. It is built to test memory: a small recurring cast and places, objects and promises
// that come back, so a writer without a reliable memory would contradict itself.
import { z } from "zod";
import type { Db } from "@/src/db";
import { callStructured, type PromptModule } from "@/src/llm/call";
import { namedChoice } from "@/src/llm/providers";

export const ScriptCharacter = z.object({ name: z.string(), sheet: z.string().describe("Appearance, manner, speech, in two or three sentences") });
export const ScriptBeat = z.object({
  place: z.string(),
  time: z.string(),
  present: z.array(z.string()).describe("Names from the cast, besides the protagonist"),
  events: z.array(z.string()).describe("Two or three things that happen in the chapter"),
  callback: z.string().describe("Something established in an earlier chapter that this chapter brings back, or 'none' for chapter 1"),
  hook: z.string(),
});
export const Script = z.object({
  protagonist: z.object({ name: z.string(), about: z.string() }),
  cast: z.array(ScriptCharacter),
  beats: z.array(ScriptBeat),
});
export type Script = z.infer<typeof Script>;

const PartOutput = z.object({ reasoning: z.string(), beats: z.array(ScriptBeat) });

interface PartInput {
  protagonist: Script["protagonist"];
  cast: z.infer<typeof ScriptCharacter>[];
  from: number;
  count: number;
  before: z.infer<typeof ScriptBeat>[];
}

export const partPrompt: PromptModule<PartInput, z.infer<typeof PartOutput>> = {
  id: "stress.script",
  version: 1,
  system: `You outline a long episodic chronicle set in Sherlock Holmes's London, one short beat per chapter, for a test of a story engine's memory. The protagonist lodges in Baker Street and helps with small matters over a year.

Rules:
- Use only the cast given, and a handful of places that recur (lodgings, a shop, a station, a church, a river stair, a club).
- Every beat brings back something an earlier chapter established: an object, a promise, a debt, an injury, an address, a name, a habit. Name it in callback.
- Things change over the chronicle and stay changed: someone moves house, an object is lost or given away, someone falls ill and recovers, a promise is kept or broken. Later beats must respect earlier changes.
- events are concrete. No mystery needs solving across the whole chronicle; each beat is a small episode.
Reason briefly first.`,
  schemaName: "script_part",
  schema: PartOutput,
  render: ({ protagonist, cast, from, count, before }) => `Protagonist: ${protagonist.name}, ${protagonist.about}.
Cast: ${cast.map((c) => `${c.name} (${c.sheet})`).join("; ")}.

${before.length ? `The beats so far, in order:\n${before.map((b, i) => `${i + 1}. ${b.place}, ${b.time}: ${b.events.join(" ")} Hook: ${b.hook}`).join("\n")}\n\n` : ""}Write beats ${from} to ${from + count - 1}.`,
};

export const STRESS_PROTAGONIST = { name: "Agnes Marlowe", about: "a pawnbroker's clerk who has taken the second-floor back room at 221 Baker Street" };
export const STRESS_CAST: z.infer<typeof ScriptCharacter>[] = [
  { name: "Sherlock Holmes", sheet: "Tall, thin, hawk-nosed; reads strangers at a glance; courteous, impatient of vagueness, dry." },
  { name: "Dr. Watson", sheet: "Warm, practical army doctor with a stiff shoulder; kindly, plain-spoken." },
  { name: "Mrs. Hudson", sheet: "The landlady; long-suffering, brisk, keeps a ledger of rents in a blue book." },
  { name: "Mr. Silas Tench", sheet: "The pawnbroker Agnes works for, in Holborn; stooped, grey-whiskered, mean with coal, honest with pledges." },
  { name: "Bessie Croft", sheet: "Mrs. Hudson's maid, sixteen, freckled, sharp-tongued, saving for a passage to Canada." },
  { name: "Inspector Lestrade", sheet: "Sallow, rat-faced Scotland Yard man; quick, jealous of his credit." },
  { name: "Mr. Arthur Penrose", sheet: "A young organist at St. Marylebone, shy, with a stammer; courts Agnes slowly." },
  { name: "Mrs. Leah Vane", sheet: "A widow who pawns her late husband's things one by one; proud, with a cough." },
];

/** Outlines `total` beats in parts of `per`, each part seeing the beats before it. */
export async function writeScript(db: Db, total: number, per = 25): Promise<Script> {
  const beats: z.infer<typeof ScriptBeat>[] = [];
  for (let from = 1; from <= total; from += per) {
    const result = await callStructured(
      { db, stage: "stress-script", tier: "small", unit: `stress/script/${from}`, choice: namedChoice("openai", "gpt-6-luna", "medium"), maxOutputTokens: 30_000, maxInputTokens: 60_000 },
      partPrompt,
      { protagonist: STRESS_PROTAGONIST, cast: STRESS_CAST, from, count: Math.min(per, total - from + 1), before: beats },
    );
    if (!result.ok) throw new Error(`script part from ${from} failed: ${result.error}`);
    beats.push(...result.output.beats.slice(0, Math.min(per, total - from + 1)));
  }
  return { protagonist: STRESS_PROTAGONIST, cast: STRESS_CAST, beats };
}
