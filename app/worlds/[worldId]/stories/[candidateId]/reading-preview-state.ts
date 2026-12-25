// The author's preview of a reading experience: the page shown, and the wait, picture and comfort the author picks for it.
// Pure: nothing is stored, fetched or timed. Synthetic text is the sample journey's own (app/samples/[slug]/read/wait-fixture.ts),
// read through the reader's selectors; the candidate's text appears only in the opening, handed in by the parent.

import { waitJourney, type WaitStep } from "@/app/samples/[slug]/read/wait-fixture";
import type { InterludeWait } from "@/app/t/[slug]/read/InterludeLeaf";
import { selectInterludeMaterial, type InterludeMaterial, type InterludePlate } from "@/app/t/[slug]/read/interlude-material";
import type { Genre } from "@/lib/catalogue";
import type { Kit } from "@/lib/kit";
import { resolveReadingExperience, type ReadingExperienceV1 } from "@/lib/reading-experience";
import { fill } from "@/lib/reading-text";
import type { ChapterView } from "@/lib/story";
import { classifyWaitState } from "@/lib/waiting-scene-state";

export const SURFACES = ["opening", "chapter", "choice", "waiting", "ending"] as const;
export type Surface = (typeof SURFACES)[number];

/** Seconds of waiting, or the content arriving at once. */
export const WAIT_CHOICES = [0, 5, 20, 45, 75, 120, "ready"] as const;
export type WaitChoice = (typeof WAIT_CHOICES)[number];

export const SAMPLE_LABEL = "Sample scene — not part of this story";
export const SAMPLE_READER = "Agnes Pell";

const SAMPLE_PLATE: InterludePlate = {
  src: "/covers/ifstori-share.png",
  alt: "A sample picture for the preview.",
  placeName: "Sample place",
  width: 1200,
  height: 630,
  unoptimized: true,
};

const journey = waitJourney();
const sampleStep = (name: string): WaitStep | undefined => journey.find((step) => step.name === name);

/** The experience the page is drawn from: the author's last valid draft, or, with none, the world's own design as a book without one reads. */
export function shownExperience(experience: ReadingExperienceV1 | null, worldKit: Kit, genre: Genre): ReadingExperienceV1 {
  return experience ?? resolveReadingExperience(null, { worldKit, genre, plannedChapters: 1 }).experience;
}

/** The sample chapter the chapter, choice and ending pages are set from. */
export function sampleChapter(): ChapterView | undefined {
  return sampleStep("completed-chapter")?.input.chapters.at(-1);
}

export function sampleParagraphs(chapter: ChapterView): string[] {
  return chapter.paragraphs.filter((p) => (p.kind ?? "prose") === "prose").map((p) => fill(p.text, SAMPLE_READER));
}

export function sampleChoiceLabels(chapter: ChapterView): string[] {
  return chapter.choices.map((c) => fill(c.label, SAMPLE_READER));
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

/** The interlude the leaf shows: the sample's own read passage and people, with the picture shown or left out. */
export function previewMaterial(picture: boolean): InterludeMaterial {
  const step = sampleStep("completed-chapter");
  const material = selectInterludeMaterial({
    chapters: step?.input.chapters ?? [],
    readerName: SAMPLE_READER,
    journalNames: Object.keys(step?.input.people ?? {}),
    placeNames: {},
    shownPlates: [],
    readEnding: null,
  });
  return { ...material, plate: picture ? SAMPLE_PLATE : null };
}
