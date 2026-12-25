// What the writer gets for one chapter: the voice sheet, the sheets of those on stage, the world's places and
// voice passages, the story so far and the brief (plan/story-creator.md, "Voice", "Context and memory").
import { getPack } from "@/src/packs";
import { Brief } from "@/src/story/brief";
import { briefFor, protagonistOf } from "@/src/story/director";
import { repeatsSecret } from "@/src/story/headless";
import { actorOf, genreOf, markLine, profileOf, tellerOf, type PlanDocument, type TellingProfile } from "@/src/story/plan";
import { currentFacts, legalActions, offeredAfter, takeAction, type StoryState } from "@/src/story/state";
import { CANON_LINE, DEFAULT_CANON } from "@/src/story/terms";
import { AUDIENCE, cadenceOfWorld, type WorldMaterial } from "@/src/story/world";
import { targetsFor } from "./cadence";
import { knowledgeLines } from "./knowledge";
import type { ChapterContext, SectionVoice, TellingVoice } from "./prompt";
import { authorLines, FORM_LINES, houseRules, narratorLine } from "./voice";

/** The narration comes from the reader's settings, so the world's own point of view and tense are left out. */
const NARRATION_FIELDS = new Set(["pointOfView", "tense"]);
const VOICE_PASSAGES = 4;

/** `lore`: the world's lore rules are part of the sheet, which only a story begun with the author controls is given (settings.outputCheck); every story begun before is written from the sheet it always had. */
export function voiceProfile(world: WorldMaterial, lore = false): string {
  const lines = world.voice.filter((v) => !NARRATION_FIELDS.has(v.field)).map((v) => `- ${v.text}`);
  const period = world.profile.filter((p) => p.field === "period" || p.field === "setting").map((p) => `- ${p.text}`);
  const audience = world.rating ? [`- ${AUDIENCE[world.rating].models}`] : [];
  // The author's lore rules: how this world works, kept in every chapter (Engine H2).
  const rules = lore ? (world.rules ?? []).map((r) => `- How this world works: ${r}`) : [];
  return `The world's voice, from ${world.name}:\n${[...period, ...lines, ...audience, ...rules].join("\n")}`;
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

const BELIEFS_PER_CHARACTER = 3;

const sameName = (a: string, b: string) => {
  const [x, y] = [a.toLowerCase(), b.toLowerCase()];
  return x === y || x.includes(y) || y.includes(x);
};

/**
 * Older plans stored a sample line as the final quoted sentence of a public sheet or speech trait.
 * Remove that structural field when building writer context; new plans describe voice
 * without storing prose for the writer to imitate.
 */
function writerSheet(sheet: string): string {
  return sheet.replace(/(?:^|\s)(?:“[^”\r\n]*[.!?]”|"[^"\r\n]*[.!?]"|‘[^’\r\n]*[.!?]’|'[^'\r\n]*[.!?]')\s*\.?\s*$/u, "").trim();
}

/**
 * Who knows what, for the characters on stage other than the one whose eyes the chapter is seen through: what the story's
 * record shows each of them concluding. The focal character's own knowledge is the established facts. Without a line
 * here, the record shows nothing of what that person holds, and the writer is told to keep to what the page has shown them.
 */
export function whoKnowsWhat(state: StoryState, onStage: string[], hero: string): string[] {
  const beliefs = currentFacts(state).filter((f) => f.kind === "belief" && f.holder);
  return onStage
    .filter((name) => !sameName(name, hero))
    .flatMap((name) => {
      const held = beliefs.filter((f) => sameName(f.holder!, name)).slice(-BELIEFS_PER_CHARACTER);
      return held.length ? [`${name} believes: ${held.map((f) => f.text).join("; ")}`] : [];
    });
}

/** A telling's voice sheet lines: its narration, its form, and its author pack's lines, under the frame author's house rules. */
function voiceLines(profile: TellingProfile, focus: string, protagonist: string, house: string[], documents: PlanDocument[]): string[] {
  const pack = getPack("author", profile.author.pack.id, profile.author.pack.version);
  return [narratorLine(profile, focus, protagonist, documents), ...(FORM_LINES[profile.form] ? [FORM_LINES[profile.form]] : []), ...authorLines(pack, profile.author.voice), ...house];
}

/** The voice sheet of each section of a brief: its narration, form and author lines (under the frame author's house rules), what it lands, and what its teller can draw on. */
export function sectionVoices(brief: Brief, hero: string, protagonist: string, base: TellingProfile, knows: (teller: TellingProfile["narrator"]["teller"]) => string[], documents: PlanDocument[] = []): SectionVoice[] | undefined {
  const house = houseRules(getPack("author", base.author.pack.id, base.author.pack.version));
  return brief.sections?.map((s, i) => ({
    number: i + 1,
    // The first section opens the chapter: a scene break before it would be a break from nothing.
    opens: i === 0 && s.mark.kind === "break" ? null : markLine(s.mark),
    voice: voiceLines(s.telling, hero, protagonist, house, documents),
    lands: s.covers.map((c) => c + 1),
    may: s.may,
    foreshadow: s.foreshadow,
    minWords: s.minWords,
    knows: knows(s.telling.narrator.teller),
  }));
}

/** The story's own telling for a chapter, and a voice sheet for each section of it. */
export function tellingVoiceOf(brief: Brief, hero: string, protagonist: string, base: TellingProfile, knows: (teller: TellingProfile["narrator"]["teller"]) => string[], documents: PlanDocument[] = []): TellingVoice {
  const sections = sectionVoices(brief, hero, protagonist, base, knows, documents);
  return { narration: narratorLine(base, hero, protagonist, documents), author: authorLines(getPack("author", base.author.pack.id, base.author.pack.version), base.author.voice), ...(sections ? { sections } : {}) };
}

/**
 * The telling of a story begun under the telling profile (C3): its own narration and author, and a voice sheet for each
 * section of this chapter, with the lines of the record that section's teller could know. Undefined for a story begun
 * before: such a story is written from the prompt it was begun with.
 */
function tellingVoice(state: StoryState, brief: Brief, hero: string): TellingVoice | undefined {
  const { plan, settings } = state;
  if (!plan || !settings || (!settings.narration && !brief.sections)) return undefined;
  const protagonist = protagonistOf(plan, settings).name;
  const base = profileOf(plan.telling, protagonist, brief.chapter.number, settings.person, settings.narration);
  // The record holds what the settings name, so it is asked by that name.
  return tellingVoiceOf(brief, hero, protagonist, base, (teller) => knowledgeLines(state, teller, settings.protagonist.name), plan.documents ?? []);
}

/**
 * The state at the chapter a brief is for. A chapter written ahead is written from the reader's state before its choice, so the
 * chapter is one choice on: the branch whose brief is this one, as planChapter made it. Where no single branch gives this brief,
 * the state is kept and the chapter lists the plan's choices as before.
 */
function stateAt(state: StoryState, brief: Brief): StoryState {
  if (state.chapter !== brief.chapter.number - 1) return state;
  const planned = JSON.stringify(brief);
  const fits = legalActions(state).flatMap((a) => {
    try {
      const next = takeAction(state, a.key);
      return JSON.stringify(Brief.parse(briefFor(next))) === planned ? [next] : [];
    } catch {
      // Not a state this brief could be for: it is left out, which keeps the plan's list.
      return [];
    }
  });
  return fits.length === 1 ? fits[0] : state;
}

/**
 * The choices the writer is told the reader is offered after a chapter. On the reader's own chapter, before its offer is recorded,
 * these are the legal ones; a recorded offer keeps the list it was written under, and other chapters keep the plan's list.
 */
function offeredLabels(state: StoryState, chapter: number): string[] {
  const open = state.chapter === chapter && !state.offered[chapter] ? legalActions(state) : offeredAfter(state.plan!, chapter);
  return open.map((a) => a.label);
}

export function chapterContext(
  state: StoryState,
  brief: Brief,
  world: WorldMaterial,
  voicePassages: string[],
  storySoFar: string,
  /** The chapter ends the story, which tells the truth: only then may the writer see a sheet that holds the answer. */
  last: boolean,
  /** The paragraphs of the world's prose anchor, in order; empty before the world has one. */
  anchor: string[] = [],
  speechSamples: ReadonlyMap<string, string[]> = new Map(),
): ChapterContext {
  const plan = state.plan!;
  const settings = state.settings!;
  const { name: protagonist, about } = protagonistOf(plan, settings);
  // Whose eyes this chapter is seen through, and who tells it, follow the plan's way of telling.
  const hero = actorOf(plan.telling, protagonist, brief.chapter.number);
  const teller = tellerOf(plan.telling);
  const characters = brief.present.map((name) => {
    // A brief stored before this may still have the placeholder on stage.
    if (name === protagonist || name === settings.protagonist.name) return { name: protagonist, sheet: `${protagonist} (the protagonist). ${about}`.trim() };
    const member = plan.cast.find((c) => c.name === name);
    if (!member) return { name, sheet: name };
    // Before the last chapter, a sheet that repeats a fixed secret is not shown: the plan checks look at briefs only.
    const sheet = `${member.name}: ${member.part}. ${writerSheet(member.sheet)}`;
    const speech = member.speech ? writerSheet(member.speech) : undefined;
    const hidden = !last && repeatsSecret(plan, [sheet, speech, member.agenda].filter(Boolean).join("\n"));
    // The book's note is held back, like the sheet, wherever it repeats a fixed secret.
    const note = plan.book?.notes.find((n) => n.key === member.key)?.note;
    const worldNote = note && !(!last && repeatsSecret(plan, note)) ? writerSheet(note) : undefined;
    // What this reader's earlier stories left true of them, where the story is written in the reader's world (a line that repeats a fixed secret waits, like the sheet).
    const earlier = (member.worldName ? (world.earlier?.[member.worldName] ?? []) : []).filter((line) => last || !repeatsSecret(plan, line));
    const samples = !hidden && member.worldName ? speechSamples.get(member.worldName)?.filter((line) => last || !repeatsSecret(plan, line)) : undefined;
    const shown = earlier.length ? `${sheet}\nFrom this reader's earlier stories in this world (a claim is only what someone says, a belief only what someone thinks):\n${earlier.map((l) => `- ${l}`).join("\n")}` : sheet;
    return {
      name,
      sheet: hidden ? member.name : shown,
      ...(worldNote && !hidden ? { worldNote } : {}),
      ...(speech && !hidden ? { speech } : {}),
      ...(samples?.length ? { speechSamples: samples } : {}),
      ...(member.agenda && !hidden ? { agenda: member.agenda } : {}),
    };
  });
  // A teller who is not on stage (one who was told, or read it) still needs a sheet, so the writer knows who is telling.
  for (const s of brief.sections ?? []) {
    const t = s.telling.narrator.teller;
    const member = t.name ? plan.cast.find((c) => c.name === t.name) : undefined;
    const sheet = member ? `${member.name}: ${member.part}. ${writerSheet(member.sheet)}` : "";
    if (member && !characters.some((c) => c.name === member.name)) characters.push({ name: member.name, sheet: !last && repeatsSecret(plan, sheet) ? member.name : `${sheet} (Tells part of this chapter; not on stage.)` });
  }
  const where = brief.setting.place.toLowerCase();
  const places = world.places
    .filter((p) => where.includes(p.name.toLowerCase().replace(/^the /, "")))
    .map((p) => ({ name: p.name, description: p.description, passages: [] }));
  const cadence = cadenceOfWorld(world);
  const pack = genreOf(plan);
  // An author the reader chose from the packs has bands of its own; the world's own voice has the book's.
  const author = settings.narration && getPack("author", settings.narration.author.id, settings.narration.author.version);
  const cap = (author && author.source === "pack" && author.cadence?.noDialogueCap) || targetsFor(pack.cadence, cadence).noDialogueCap;
  const telling = tellingVoice(state, brief, hero);
  return {
    genreId: pack.id,
    genreVersion: pack.version,
    voice: {
      profile: `${voiceProfile(world, Boolean(settings.outputCheck))}\n- ${CANON_LINE[settings.canon ?? DEFAULT_CANON]}`,
      cadence: [
        `Where narration runs past about ${cap} words, break it with a line of speech or a short exchange.`,
      ],
      genreNotes: pack.writerNotes,
      tone: settings.tone,
      narration: { person: teller ? "third" : settings.person, tense: settings.narration?.tense ?? "past", focus: hero, teller },
      ...(telling ? { telling } : {}),
    },
    characters,
    places,
    voicePassages,
    anchor,
    ...(settings.scenes !== undefined ? { sceneFormVersion: settings.scenes } : {}),
    knowledge: whoKnowsWhat(state, brief.present, hero),
    offered: offeredLabels(stateAt(state, brief), brief.chapter.number),
    storySoFar,
    brief,
  };
}
