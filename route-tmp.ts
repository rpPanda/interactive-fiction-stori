import { readFileSync } from "node:fs";
import { emptyStory, legalActions, takeAction, acceptedOffer, type StoryState } from "./src/story/state";
const { plan, settings } = JSON.parse(readFileSync(process.argv[2], "utf8"));
const want = process.argv[3];
const skip = Number(process.argv[4] ?? 0);
let found = 0;
const walk = (s: StoryState, path: string[]): string[] | null => {
  if (s.ending) return s.ending === want && found++ >= skip ? path : null;
  for (const a of legalActions(s).reverse()) { const r = walk(takeAction(s, a.key), [...path, a.key]); if (r) return r; }
  return null;
};
const r = walk({ ...emptyStory(), plan, settings }, []);
console.log(r?.join(","));
let s: StoryState = { ...emptyStory(), plan, settings };
for (const k of r ?? []) { const l = legalActions(s); console.log(s.chapter, l.map((a) => a.key + (a.requires.clues.length || a.requires.flags.length ? "*" : "")).join(" "), "->", k); s = takeAction(s, k); }
