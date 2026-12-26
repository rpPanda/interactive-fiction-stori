// The author's preview of a reading experience: the page shown, and the wait, picture and comfort the author picks for it.
// Pure: nothing is stored, fetched or timed. Synthetic text is the sample journey's own (app/samples/[slug]/read/wait-fixture.ts)
// and the sample story it compiles from (lib/reading.ts), read through the reader's selectors; the candidate's text appears
// only in the opening, handed in by the parent.

import { waitJourney, type WaitStep } from "@/app/samples/[slug]/read/wait-fixture";
import type { InterludePicture, InterludeWait } from "@/app/t/[slug]/read/InterludeLeaf";
import { selectInterludeMaterial, shownInterludePlates, type InterludeMaterial } from "@/app/t/[slug]/read/interlude-material";
import type { Genre } from "@/lib/catalogue";
import type { Kit } from "@/lib/kit";
import type { Groups } from "@/lib/kit-vocab";
import { getStory } from "@/lib/reading";
import { resolveReadingExperience, type Interlude, type InteriorMode, type ReadingExperienceV1 } from "@/lib/reading-experience";
import { fill, PLACES } from "@/lib/reading-text";
import type { ChapterView, SampleChoice } from "@/lib/story";
import { classifyWaitState } from "@/lib/waiting-scene-state";
import { recapOf } from "@/app/t/[slug]/read/kit-marks";

export const SURFACES = ["opening", "chapter", "choice", "waiting", "part-end", "ending"] as const;
export type Surface = (typeof SURFACES)[number];

/** Seconds of waiting, or the content arriving at once. */
export const WAIT_CHOICES = [0, 5, 20, 45, 75, 120, "ready"] as const;
export type WaitChoice = (typeof WAIT_CHOICES)[number];

export const SAMPLE_LABEL = "Sample scene — not part of this story";
export const SAMPLE_READER = "Agnes Pell";

const journey = waitJourney();
const sampleStep = (name: string): WaitStep | undefined => journey.find((step) => step.name === name);

// The sample's places, named as the world names them. A chapter view carries a choice's label but not the line it is told by,
// so each line is read from the sample story the journey compiles from.
const SAMPLE_PLACE_NAMES = Object.fromEntries(Object.entries(PLACES.holmes).map(([id, place]) => [id, place.name]));
const SAMPLE_CHOICES: SampleChoice[] = Object.values(getStory("lamplighters-ledger")?.chapters ?? {}).flatMap((chapter) => chapter.choices ?? []);

/** The sample's line for a choice, as the reader is told it once the choice is made. */
export function sampleTold(choiceId: string): string {
  return fill(SAMPLE_CHOICES.find((choice) => choice.id === choiceId)?.told ?? "", SAMPLE_READER);
}

/** The experience the page is drawn from: the author's last valid draft, or, with none, the world's own design as a book without one reads. */
export function shownExperience(experience: ReadingExperienceV1 | null, worldKit: Kit, genre: Genre): ReadingExperienceV1 {
  return experience ?? resolveReadingExperience(null, { worldKit, genre, plannedChapters: 1 }).experience;
}

/** The sample chapter the chapter, choice and ending pages are set from. */
export function sampleChapter(): ChapterView | undefined {
  return sampleStep("completed-chapter")?.input.chapters.at(-1);
}

/** The part break from the same synthetic route the reader's interlude preview uses. */
export function samplePartEnd() {
  const input = sampleStep("part-break")?.input;
  return {
    recap: recapOf(input?.chapters ?? []),
    people: Object.keys(input?.people ?? {}).map((name) => ({ name, entry: false })),
    stage: input?.actBreak?.stage,
  };
}

/** The choice a fresh preview has picked: the first the sample's choice page offers. */
export const DEFAULT_CHOICE_ID = sampleChapter()?.choices[0]?.id ?? "";

export function sampleParagraphs(chapter: ChapterView): string[] {
  return chapter.paragraphs.filter((p) => (p.kind ?? "prose") === "prose").map((p) => fill(p.text, SAMPLE_READER));
}

export type PreviewChoice = { id: string; label: string; told: string };

/** The chapter's choices as the reader sees them, each with the line it is told by once made. */
export function sampleChoices(chapter: ChapterView): PreviewChoice[] {
  return chapter.choices.map((choice) => ({ id: choice.id, label: fill(choice.label, SAMPLE_READER), told: sampleTold(choice.id) }));
}

/** The leaf's wait at a chosen length, by the reader's own thresholds (lib/waiting-scene-state.ts). */
export function waitFor(choice: WaitChoice): InterludeWait {
  if (choice === "ready") return { phase: "ready", destination: "passage" };
  const state = classifyWaitState({
    closed: false,
    unavailable: false,
    failed: false,
    refused: false,
    budgetHold: false,
    transportOutage: false,
    hasView: true,
    pendingChoice: true,
    pendingPartEnd: false,
    awaitingOffer: false,
    blank: true,
    choicesReady: false,
    endingReady: false,
    elapsedMs: choice * 1000,
  });
  return state.phase === "waiting" ? state : { phase: "ready", destination: "passage" };
}

/** The scene's identity: remount its stateful leaf when an author changes any input that chooses the scene. */
export function previewInterludeKey(input: {
  wait: WaitChoice;
  picture: boolean;
  interlude: Interlude;
  interior: InteriorMode;
  frequency: Groups["pictures"]["frequency"];
  choiceId: string;
}): string {
  return JSON.stringify([input.wait, input.picture, input.interlude, input.interior, input.frequency, input.choiceId]);
}

/**
 * The interlude the leaf shows: the sample's two chapters, the second taken with the choice picked, so its places are named
 * and, when the picture is shown, drawn as the reader's own picture rule gives them.
 */
export function previewMaterial(picture: boolean, frequency: Groups["pictures"]["frequency"], choiceId: string): InterludeMaterial {
  const step = sampleStep("completed-chapter");
  const chapters = (step?.input.chapters ?? []).map((chapter, index, all) =>
    index === all.length - 1 ? { ...chapter, chosen: { id: choiceId, told: sampleTold(choiceId) } } : chapter,
  );
  return selectInterludeMaterial({
    chapters,
    readerName: SAMPLE_READER,
    journalNames: Object.keys(step?.input.people ?? {}),
    placeNames: SAMPLE_PLACE_NAMES,
    shownPlates: picture ? shownInterludePlates(chapters, PLACES.holmes, frequency) : [],
    readEnding: null,
  });
}

/** Only the fields present on the live reader's memory picture cross into the shared interlude. */
export function previewPictures(material: InterludeMaterial): InterludePicture[] {
  if (!material.plate || !material.passage) return [];
  return [
    {
      src: material.plate.src,
      alt: material.plate.alt,
      width: material.plate.width,
      height: material.plate.height,
      chapter: material.passage.chapter,
    },
  ];
}
