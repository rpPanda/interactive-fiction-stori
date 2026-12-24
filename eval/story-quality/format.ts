// The blinding and the page of the human story-quality comparison (rubric.md). A page holds only what a judge may see:
// the prose and the choices offered. Everything that says where a story came from goes to the key, never the page.
import { createHash } from "node:crypto";
import { z } from "zod";

/** One story's record in a bench run's run.json. `storyId` is the bench file's id and names the story's page; `dbStoryId` is the story row's id. */
export const RunRecord = z.object({
  storyId: z.string().regex(/^[a-z0-9_-]+$/i),
  dbStoryId: z.string().nullable(),
  world: z.string().min(1).nullable(),
  chaptersFinished: z.number().int().nonnegative(),
  words: z.number().nonnegative(),
  costUsd: z.number().nonnegative(),
  /** The reader's wait for each finished chapter, in order. */
  seconds: z.array(z.number().nonnegative()),
  failure: z.string().nullable(),
});
export type RunRecord = z.infer<typeof RunRecord>;

export interface ShownStory {
  chapters: { paragraphs: { text: string; kind?: string }[]; choices: { label: string; taken: boolean }[] }[];
  /** The epilogue's paragraphs; null when the ending is not shown. */
  ending: { text: string; kind?: string }[] | null;
}

export const LABELS = ["A", "B"] as const;

/** Which story is A and which B: the same for a seed and a pair of stories, whichever order they are given in. */
export function assignLabels(ids: [string, string], seed: string): [string, string] {
  const [first, second] = [...ids].sort();
  const swap = createHash("sha256").update(JSON.stringify([seed, first, second])).digest()[0] & 1;
  return swap ? [second, first] : [first, second];
}

export function proseWords(story: ShownStory): number {
  const paragraphs = [...story.chapters.flatMap((c) => c.paragraphs), ...(story.ending ?? [])];
  return paragraphs.reduce((n, p) => n + p.text.split(/\s+/).filter(Boolean).length, 0);
}

export function renderPage(label: (typeof LABELS)[number], story: ShownStory): string {
  const prose = (paragraphs: { text: string; kind?: string }[]) => paragraphs.flatMap((p) => [p.kind === "break" ? "* * *" : p.text, ""]);
  const out = [`# Story ${label}`, ""];
  story.chapters.forEach((chapter, i) => {
    out.push(`## Chapter ${i + 1}`, "", ...prose(chapter.paragraphs));
    if (chapter.choices.length) out.push("**Choices offered:**", "", ...chapter.choices.map((c) => `- ${c.label}${c.taken ? " **(taken)**" : ""}`), "");
  });
  if (story.ending) out.push("## Ending", "", ...prose(story.ending));
  return out.join("\n");
}
