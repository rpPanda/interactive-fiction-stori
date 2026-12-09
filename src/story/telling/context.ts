// What the writer gets for one chapter: the voice sheet, the sheets of those on stage, the world's places and
// voice passages, the story so far and the brief (plan/story-creator.md, "Voice", "Context and memory").
import type { Brief } from "@/src/story/brief";
import { repeatsSecret } from "@/src/story/headless";
import { MYSTERY } from "@/src/story/playbooks/mystery";
import { actorOf, tellerOf } from "@/src/story/plan";
import type { StoryState } from "@/src/story/state";
import { CANON_LINE, DEFAULT_CANON } from "@/src/story/terms";
import { AUDIENCE, type WorldMaterial } from "@/src/story/world";
import type { ChapterContext } from "./prompt";

/** The narration comes from the reader's settings, so the world's own point of view and tense are left out. */
const NARRATION_FIELDS = new Set(["pointOfView", "tense"]);
const VOICE_PASSAGES = 4;

export function voiceProfile(world: WorldMaterial): string {
  const lines = world.voice.filter((v) => !NARRATION_FIELDS.has(v.field)).map((v) => `- ${v.text}`);
  const period = world.profile.filter((p) => p.field === "period" || p.field === "setting").map((p) => `- ${p.text}`);
  const audience = world.rating ? [`- ${AUDIENCE[world.rating].models}`] : [];
  return `The world's voice, from ${world.name}:\n${[...period, ...lines, ...audience].join("\n")}`;
}

/** Addresses of a few paragraphs that show the world's voice, one from each aspect first. */
export function voicePassageAddresses(world: WorldMaterial): string[] {
  const aspects = world.voice.filter((v) => !NARRATION_FIELDS.has(v.field));
  const picked: string[] = [];
  for (let round = 0; picked.length < VOICE_PASSAGES && aspects.some((a) => a.passages[round]); round++) {
    for (const a of aspects) if (a.passages[round] && picked.length < VOICE_PASSAGES && !picked.includes(a.passages[round])) picked.push(a.passages[round]);
  }
  return picked;
}

export function chapterContext(
  state: StoryState,
  brief: Brief,
  world: WorldMaterial,
  voicePassages: string[],
  storySoFar: string,
  /** The chapter ends the story, which tells the truth: only then may the writer see a sheet that holds the answer. */
  last: boolean,
): ChapterContext {
  const plan = state.plan!;
  const settings = state.settings!;
  const protagonist = settings.protagonist.name;
  // Whose eyes this chapter is seen through, and who tells it, follow the plan's way of telling.
  const hero = actorOf(plan.telling, protagonist, brief.chapter.number);
  const teller = tellerOf(plan.telling);
  const characters = brief.present.map((name) => {
    if (name === protagonist) return { name, sheet: `${protagonist} (the protagonist). ${settings.protagonist.about}`.trim() };
    const member = plan.cast.find((c) => c.name === name);
    if (!member) return { name, sheet: name };
    // Before the last chapter, a sheet that repeats a fixed secret is not shown: the plan checks look at briefs only.
    const sheet = `${member.name}: ${member.part}. ${member.sheet}`;
    const hidden = !last && repeatsSecret(plan, sheet);
    // The book's note is held back, like the sheet, wherever it repeats a fixed secret.
    const note = plan.book?.notes.find((n) => n.key === member.key)?.note;
    const worldNote = note && !(!last && repeatsSecret(plan, note)) ? note : undefined;
    return { name, sheet: hidden ? member.name : sheet, ...(worldNote && !hidden ? { worldNote } : {}) };
  });
  const where = brief.setting.place.toLowerCase();
  const places = world.places
    .filter((p) => where.includes(p.name.toLowerCase().replace(/^the /, "")))
    .map((p) => ({ name: p.name, description: p.description, passages: [] }));
  return {
    voice: {
      profile: `${voiceProfile(world)}\n- ${CANON_LINE[settings.canon ?? DEFAULT_CANON]}`,
      genreNotes: [MYSTERY.telling],
      tone: settings.tone,
      narration: { person: teller ? "third" : settings.person, tense: "past", focus: hero, teller },
    },
    characters,
    places,
    voicePassages,
    storySoFar,
    brief,
  };
}
