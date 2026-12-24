import { createHash } from "node:crypto";

export interface BlindStory {
  run: string;
  storyId: string;
  text: string;
}

export interface BlindPage {
  number: number;
  markdown: string;
}

export interface BlindSet {
  pages: BlindPage[];
  key: Record<string, { run: string; storyId: string }>;
  scoresCsv: string;
}

function firstChapter(markdown: string, storyId: string): string {
  const lines = markdown.split(/\r?\n/);
  const chapterHeading = /^## Chapter (\d+)$/;
  const first = lines.findIndex((line) => chapterHeading.exec(line)?.[1] === "1");
  if (first < 0) throw new Error(`${storyId}: --chapters 1 needs a "## Chapter 1" heading`);

  const body: string[] = [];
  for (const line of lines.slice(first + 1)) {
    const number = chapterHeading.exec(line)?.[1];
    if (number && Number(number) > 1) break;
    body.push(line.replace(/\s*\*\*\(taken\)\*\*/g, ""));
  }
  const text = body.join("\n").trim();
  if (!text) throw new Error(`${storyId}: chapter 1 has no prose`);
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

export function makeBlindSet(stories: readonly BlindStory[], seed: string, chaptersOne = false): BlindSet {
  if (new Set(stories.map((story) => story.run)).size < 2) throw new Error("blind sets need stories from at least two run folders");
  if (stories.some((story) => !story.text.trim())) throw new Error("blind sets cannot include an empty story");

  const ordered = shuffled(stories, seed);
  const key: BlindSet["key"] = {};
  const pages = ordered.map((story, index) => {
    const number = index + 1;
    key[String(number)] = { run: story.run, storyId: story.storyId };
    const text = chaptersOne ? firstChapter(story.text, story.storyId) : storyBody(story.text, story.storyId);
    return { number, markdown: `# Page ${number}\n\n${text}\n` };
  });
  const headers = [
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
  const scoresCsv = [headers.join(","), ...pages.map(({ number }) => [number, ...headers.slice(1).map(() => "")].join(","))].join("\n") + "\n";

  return { pages, key, scoresCsv };
}
