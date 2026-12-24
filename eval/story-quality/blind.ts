import { createHash } from "node:crypto";

export interface BlindStory {
  run: string;
  storyId: string;
  text: string;
}

export interface BlindSkip {
  run: string;
  storyId: string;
  reason: string;
}

export interface BlindOmission {
  storyId: string;
  missingRuns: string[];
}

export interface BlindIncludedFailure {
  run: string;
  storyId: string;
  reason: string;
}

export interface BlindPage {
  number: number;
  pair: number;
  markdown: string;
}

export interface BlindKey {
  seed: string;
  pages: Record<string, { run: string; storyId: string; pair: number }>;
  omitted: BlindOmission[];
  skipped: BlindSkip[];
  includedFailures: BlindIncludedFailure[];
}

export interface BlindSet {
  pages: BlindPage[];
  key: BlindKey;
  scoresCsv: string;
  howToScore: string;
}

export interface BlindSetOptions {
  chapterLimit?: number;
  runs?: readonly string[];
  skipped?: BlindSkip[];
  includedFailures?: BlindIncludedFailure[];
}

function firstChapters(markdown: string, storyId: string, limit: number): string {
  const lines = markdown.split(/\r?\n/);
  const chapterHeading = /^## Chapter (\d+)$/;
  const first = lines.findIndex((line) => chapterHeading.exec(line)?.[1] === "1");
  if (first < 0) throw new Error(`${storyId}: --chapters needs a "## Chapter 1" heading`);

  const body: string[] = [];
  const seen = new Set<number>([1]);
  for (const line of lines.slice(first + 1)) {
    if (line === "## Ending") break;
    const number = chapterHeading.exec(line)?.[1];
    if (number && Number(number) > limit) break;
    if (number) seen.add(Number(number));
    body.push(line.replace(/\s*\*\*\(taken\)\*\*/g, ""));
  }
  for (let chapter = 1; chapter <= limit; chapter++) {
    if (!seen.has(chapter)) throw new Error(`${storyId}: --chapters ${limit} needs a "## Chapter ${chapter}" heading`);
  }
  const text = body.join("\n").trim();
  if (!text) throw new Error(`${storyId}: the requested chapters have no prose`);
  return text;
}

function storyBody(markdown: string, storyId: string): string {
  const lines = markdown.split(/\r?\n/);
  const header = lines.findIndex((line) => /^# Story [A-Z]$/.test(line));
  if (header !== 0) throw new Error(`${storyId}: story markdown must start with "# Story A" or "# Story B"`);
  return lines.slice(header + 1).join("\n").trim();
}

function shuffled<T>(items: readonly T[], seed: string): T[] {
  const out = [...items];
  const digest = createHash("sha256").update(seed).digest();
  let state = digest.readUInt32BE(0);
  const random = () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 0x1_0000_0000;
  };

  for (let index = out.length - 1; index > 0; index--) {
    const target = Math.floor(random() * (index + 1));
    [out[index], out[target]] = [out[target], out[index]];
  }
  return out;
}

export function makeBlindSet(stories: readonly BlindStory[], seed: string, options: BlindSetOptions = {}): BlindSet {
  const runs = [...new Set(options.runs ?? stories.map((story) => story.run))];
  if (runs.length < 2) throw new Error("blind sets need stories from at least two run folders");
  if (options.chapterLimit !== undefined && (!Number.isSafeInteger(options.chapterLimit) || options.chapterLimit < 1)) {
    throw new Error("--chapters must be a positive whole number");
  }
  if (stories.some((story) => !story.text.trim())) throw new Error("blind sets cannot include an empty story");

  const byStory = new Map<string, Map<string, BlindStory>>();
  for (const story of stories) {
    if (!runs.includes(story.run)) throw new Error(`${story.run}: story belongs to a run not included in the blind set`);
    const byRun = byStory.get(story.storyId) ?? new Map<string, BlindStory>();
    if (byRun.has(story.run)) throw new Error(`${story.run}: duplicate story id ${story.storyId}`);
    byRun.set(story.run, story);
    byStory.set(story.storyId, byRun);
  }

  const omissions = [...byStory.entries()]
    .map(([storyId, byRun]) => ({ storyId, missingRuns: runs.filter((run) => !byRun.has(run)) }))
    .filter((omission) => omission.missingRuns.length > 0);
  const pairs = [...byStory.entries()]
    .filter(([, byRun]) => runs.every((run) => byRun.has(run)))
    .map(([storyId, byRun]) => ({ storyId, stories: runs.map((run) => byRun.get(run)!) }));
  const orderedPairs = shuffled(pairs, `${seed}/pairs`);
  const ordered = orderedPairs.flatMap(({ storyId, stories: pairStories }) => shuffled(pairStories, `${seed}/${storyId}`));
  const key: BlindKey = {
    seed,
    pages: {},
    omitted: omissions,
    skipped: options.skipped ?? [],
    includedFailures: options.includedFailures ?? [],
  };
  const pairByStory = new Map(orderedPairs.map(({ storyId }, index) => [storyId, index + 1]));
  const pages = ordered.map((story, index) => {
    const number = index + 1;
    const pair = pairByStory.get(story.storyId)!;
    key.pages[String(number)] = { run: story.run, storyId: story.storyId, pair };
    const text = options.chapterLimit === undefined
      ? storyBody(story.text, story.storyId)
      : firstChapters(story.text, story.storyId, options.chapterLimit);
    return { number, pair, markdown: `# Page ${number}\n\n${text}\n` };
  });
  const headers = [
    "pair",
    "page",
    "continuity",
    "continuity_passage",
    "voice",
    "voice_passage",
    "stakes_and_hook",
    "stakes_and_hook_passage",
    "flow",
    "flow_passage",
    "overall",
    "overall_passage",
  ];
  const scoresCsv = [
    headers.join(","),
    ...pages.map(({ number, pair }) => [pair, number, ...headers.slice(2).map(() => "")].join(",")),
  ].join("\n") + "\n";
  const howToScore = `# How to score these stories

Score each criterion on its own, in whole numbers, and note the line or moment that decided it.
Pages with the same pair number are the same story across the run folders.
With \`--chapters N\`, each page is an excerpt of the first N chapters, not the whole story; do not penalize it for having no ending.

| Score | Meaning |
|---|---|
| 1 | Fails: it gets in the way of reading on |
| 2 | Weak: the faults are frequent |
| 3 | Adequate: it works, with nothing to remember |
| 4 | Good: mostly assured, with small faults |
| 5 | Excellent: you would point to it as an example |

## Criteria

| Criterion | 1 looks like | 5 looks like |
|---|---|---|
| Continuity | Contradictions you cannot miss | No slips; earlier details return correctly |
| Voice | Generic or overwrought, with repeated tics | A consistent, specific voice suited to the story |
| Stakes and hook | Nothing pulls; no one stands to lose anything | A pressing early question and a loss you can name and care about |
| Flow | It stalls, repeats, or rushes past what matters | Room where it counts; speed where it does not |
| Overall | It gets in the way of reading on | You would point to it as an example |
`;

  return { pages, key, scoresCsv, howToScore };
}
