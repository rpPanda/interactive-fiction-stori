import { fill, nameIn, type Place } from "@/lib/reading-text";
import type { ChapterView, Paragraph, SectionView } from "@/lib/story";
import type { Groups } from "@/lib/kit-vocab";
import { platesHere, sectionRuns } from "./kit-marks";

const PASSAGE_MAX_CHARS = 360;

export type InterludeChapter = Omit<
  Pick<ChapterView, "number" | "title" | "paragraphs" | "sections" | "complete" | "chosen" | "part">,
  "paragraphs" | "sections"
> & { paragraphs: readonly Paragraph[]; sections?: readonly SectionView[] };

export type InterludePlate = {
  src: string;
  alt: string;
  placeName: string;
  width: number;
  height: number;
  unoptimized: boolean;
};

export type InterludeShownPlate = InterludePlate & {
  chapter: number;
  section: number | null;
  placeId: string;
};

export type InterludePlateBlock = Pick<InterludeChapter, "number" | "part" | "paragraphs" | "sections">;

export type InterludePlateAssignment = InterludeShownPlate & {
  paragraphId: string;
  failed: boolean;
};

export type InterludeReadEnding = {
  read: true;
  number: number;
  title: string;
  part?: number;
  paragraphs: readonly Paragraph[];
  sections?: readonly SectionView[];
  line: string;
  epilogue: readonly Paragraph[];
  epilogueSections?: readonly SectionView[];
};

export type InterludeMaterialInput = {
  chapters: readonly InterludeChapter[];
  readerName: string;
  journalNames: readonly string[];
  placeNames: Readonly<Record<string, string>>;
  shownPlates: readonly InterludeShownPlate[];
  readEnding: InterludeReadEnding | null;
};

/** Null means an unavailable single item; [] means there are no safe items of that kind. */
export type InterludeMaterial = {
  passage: { chapter: number; text: string; source: "paragraph" | "told-line" } | null;
  plate: InterludePlate | null;
  letter: { chapter: number; attribution: string; lines: { kind: NonNullable<Paragraph["kind"]>; text: string }[] } | null;
  people: string[];
  stops: { chapter: number; placeName: string; toldLine: string | null; plate: InterludePlate | null }[];
  records: { chapter: number; heading: string; toldLine: string; miniature: InterludePlate | null }[];
};

type ReadChapter = InterludeChapter & { chosen: NonNullable<InterludeChapter["chosen"]> };
type TextPart = { number: number; title: string; paragraphs: readonly Paragraph[]; sections?: readonly SectionView[] };
type Entry = { number: number; title: string; told: string };

const hasText = (text: string) => text.trim().length > 0;
const placeIdOf = (paragraph: Paragraph) => paragraph.place ?? paragraph.plate;
const sectionOf = (paragraph: Paragraph) => paragraph.section ?? null;
const sceneKey = (chapter: number, section: number | null, placeId: string) => `${chapter}/${section ?? ""}/${placeId}`;

function proseParagraph(chapter: TextPart, paragraph: Paragraph) {
  if ((paragraph.kind ?? "prose") !== "prose") return false;
  const form = paragraph.section === undefined ? undefined : chapter.sections?.[paragraph.section]?.form;
  return (form ?? "prose") === "prose";
}

/** Paragraphs whose prose is rendered by Reader.renderBeat, in document order. */
function plateBearingParagraphs(block: InterludePlateBlock): readonly Paragraph[] {
  if (!block.sections) return block.paragraphs;
  return sectionRuns([...block.paragraphs]).flatMap(({ section, items }) => {
    const form = block.sections?.[section]?.form;
    if (!form || form === "prose") {
      return items.filter((paragraph) => paragraph.kind === undefined || paragraph.kind === "prose");
    }
    const lead = items.findIndex((paragraph) => paragraph.kind !== "break");
    const signature = items.findLastIndex((paragraph) => paragraph.kind === "signature");
    return lead >= 0 && signature >= lead ? items.slice(signature + 1) : [];
  });
}

/**
 * Assigns plates in document order. Pass only the paragraphs in the displayed extent of each
 * block; a failed assignment still consumes its place, chapter, or part frequency.
 */
export function interludePlateAssignments(
  blocks: readonly InterludePlateBlock[],
  places: Readonly<Record<string, Place>>,
  frequency: Groups["pictures"]["frequency"],
  failedPlates: ReadonlySet<string> = new Set(),
): InterludePlateAssignment[] {
  const seenPlaces = new Set<string>();
  const platedChapters = new Set<number>();
  const platedParts = new Set<number>();
  const assignments: InterludePlateAssignment[] = [];
  for (const block of blocks) {
    for (const paragraph of plateBearingParagraphs(block)) {
      const placeId = placeIdOf(paragraph);
      if (!placeId) continue;
      const place = places[placeId];
      const plate = place?.plate;
      if (
        platesHere(frequency, {
          hasPlate: Boolean(plate),
          placeSeen: seenPlaces.has(placeId),
          chapterPlated: platedChapters.has(block.number),
          partPlated: platedParts.has(block.part ?? 1),
        }) &&
        plate
      ) {
        platedChapters.add(block.number);
        platedParts.add(block.part ?? 1);
        assignments.push({
          chapter: block.number,
          section: sectionOf(paragraph),
          placeId,
          paragraphId: paragraph.id,
          src: plate.src,
          alt: plate.alt,
          placeName: place.name,
          width: plate.width,
          height: plate.height,
          unoptimized: true,
          failed: failedPlates.has(plate.src),
        });
      }
      seenPlaces.add(placeId);
    }
  }
  return assignments;
}

function shownPlateFrom(assignment: InterludePlateAssignment): InterludeShownPlate {
  return {
    chapter: assignment.chapter,
    section: assignment.section,
    placeId: assignment.placeId,
    src: assignment.src,
    alt: assignment.alt,
    placeName: assignment.placeName,
    width: assignment.width,
    height: assignment.height,
    unoptimized: assignment.unoptimized,
  };
}

/** Replays the plate rule over confirmed history and the read ending. */
export function shownInterludePlates(
  chapters: readonly InterludeChapter[],
  places: Readonly<Record<string, Place>>,
  frequency: Groups["pictures"]["frequency"],
  failedPlates: ReadonlySet<string> = new Set(),
  readEnding: InterludeReadEnding | null = null,
): InterludeShownPlate[] {
  const confirmed = chapters.filter((chapter) => chapter.complete && chapter.chosen !== null);
  const lastNumber = confirmed.at(-1)?.number ?? 0;
  const ending = readEnding?.read && readEnding.number > lastNumber ? readEnding : null;
  const blocks: InterludePlateBlock[] = confirmed.map(({ number, part, paragraphs, sections }) => ({
    number,
    part,
    paragraphs,
    sections,
  }));
  if (ending) {
    blocks.push(
      { number: ending.number, part: ending.part, paragraphs: ending.paragraphs, sections: ending.sections },
      { number: ending.number, part: ending.part, paragraphs: ending.epilogue, sections: ending.epilogueSections },
    );
  }
  return interludePlateAssignments(blocks, places, frequency, failedPlates)
    .filter((assignment) => !assignment.failed)
    .map(shownPlateFrom);
}

function interludePlate(shown: InterludeShownPlate | undefined, placeName: string | undefined): InterludePlate | null {
  return shown && placeName
    ? {
        src: shown.src,
        alt: shown.alt,
        placeName,
        width: shown.width,
        height: shown.height,
        unoptimized: shown.unoptimized,
      }
    : null;
}

function letterIn(chapter: TextPart, chapterNumber: number, readerName: string) {
  for (let sectionIndex = (chapter.sections?.length ?? 0) - 1; sectionIndex >= 0; sectionIndex -= 1) {
    if (chapter.sections?.[sectionIndex].form !== "letter") continue;
    const items = chapter.paragraphs.filter((paragraph) => paragraph.section === sectionIndex);
    const lead = items.findIndex((paragraph) => paragraph.kind !== "break");
    const signature = items.findLastIndex((paragraph) => paragraph.kind === "signature" && hasText(paragraph.text));
    if (lead < 0 || signature < lead) continue;
    const lines = items
      .slice(lead, signature + 1)
      .filter((paragraph) => paragraph.kind === "break" || hasText(paragraph.text))
      .map((paragraph) => ({ kind: paragraph.kind ?? "prose", text: fill(paragraph.text, readerName) }));
    const attribution = lines.find((line) => line.kind === "heading")?.text ?? lines.findLast((line) => line.kind === "signature")?.text;
    if (attribution) return { chapter: chapterNumber, attribution, lines };
  }
  return null;
}

export function selectInterludeMaterial(input: InterludeMaterialInput): InterludeMaterial {
  const chapters = input.chapters.filter((chapter): chapter is ReadChapter => chapter.complete && chapter.chosen !== null);
  const lastNumber = chapters.at(-1)?.number ?? 0;
  const ending = input.readEnding?.read && input.readEnding.number > lastNumber ? input.readEnding : null;
  const entries: Entry[] = chapters.map((chapter) => ({ number: chapter.number, title: chapter.title, told: chapter.chosen.told }));
  if (ending) entries.push({ number: ending.number, title: ending.title, told: ending.line });
  const parts: TextPart[] = chapters.map(({ number, title, paragraphs, sections }) => ({ number, title, paragraphs, sections }));
  if (ending) {
    parts.push(
      { number: ending.number, title: ending.title, paragraphs: ending.paragraphs, sections: ending.sections },
      { number: ending.number, title: ending.title, paragraphs: ending.epilogue, sections: ending.epilogueSections },
    );
  }

  const marked = new Set(
    parts.flatMap((part) =>
      plateBearingParagraphs(part).flatMap((paragraph) => {
        const placeId = placeIdOf(paragraph);
        return placeId ? [sceneKey(part.number, sectionOf(paragraph), placeId)] : [];
      }),
    ),
  );
  const shown = input.shownPlates.filter((plate) => marked.has(sceneKey(plate.chapter, plate.section, plate.placeId)));
  const plateForScene = (chapter: number, section: number | null, placeId?: string) => {
    if (!placeId) return null;
    const name = input.placeNames[placeId];
    return interludePlate(shown.find((plate) => plate.chapter === chapter && plate.section === section && plate.placeId === placeId), name);
  };

  let passage: InterludeMaterial["passage"] = null;
  let passagePlate: InterludePlate | null = null;
  for (let partIndex = parts.length - 1; partIndex >= 0 && !passage; partIndex -= 1) {
    const part = parts[partIndex];
    let scene: string | undefined;
    let section: number | null = null;
    const located = part.paragraphs.map((paragraph) => {
      const nextSection = sectionOf(paragraph);
      if (nextSection !== section) {
        section = nextSection;
        scene = undefined;
      }
      const placeId = placeIdOf(paragraph);
      if (placeId) scene = placeId;
      return { paragraph, section: nextSection, scene };
    });
    for (let index = located.length - 1; index >= 0; index -= 1) {
      const item = located[index];
      if (!proseParagraph(part, item.paragraph) || !hasText(item.paragraph.text) || item.paragraph.text.length > PASSAGE_MAX_CHARS) continue;
      passage = { chapter: part.number, text: fill(item.paragraph.text, input.readerName), source: "paragraph" };
      passagePlate = plateForScene(part.number, item.section, item.scene);
      break;
    }
  }
  if (!passage) {
    const newest = entries.findLast((entry) => hasText(entry.told));
    if (newest) passage = { chapter: newest.number, text: fill(newest.told, input.readerName), source: "told-line" };
  }

  let letter: InterludeMaterial["letter"] = null;
  for (let index = parts.length - 1; index >= 0 && !letter; index -= 1) {
    letter = letterIn(parts[index], parts[index].number, input.readerName);
  }

  const confirmedParagraphs = parts.flatMap((part) => part.paragraphs);
  const confirmedText = confirmedParagraphs.map((paragraph) => paragraph.text).join("\n");
  const met = new Set(confirmedParagraphs.flatMap((paragraph) => paragraph.meets ?? []));
  const people = [
    ...new Set(
      input.journalNames.flatMap((entry) => {
        const name = entry.trim();
        return name && (met.has(name) || nameIn(confirmedText, name)) ? [name] : [];
      }),
    ),
  ].slice(0, 3);

  const stops: InterludeMaterial["stops"] = [];
  const seenPlaces = new Set<string>();
  for (const part of parts) {
    for (const paragraph of part.paragraphs) {
      const placeId = placeIdOf(paragraph);
      const placeName = placeId ? input.placeNames[placeId] : undefined;
      if (!placeId || !placeName || seenPlaces.has(placeId)) continue;
      seenPlaces.add(placeId);
      const line = entries.findLast((entry) => entry.number === part.number)?.told;
      const shownPlate = shown.find((plate) => plate.chapter === part.number && plate.section === sectionOf(paragraph) && plate.placeId === placeId);
      stops.push({
        chapter: part.number,
        placeName,
        toldLine: line && hasText(line) ? fill(line, input.readerName) : null,
        plate: interludePlate(shownPlate, placeName),
      });
    }
  }

  const miniatureFor = (chapter: number) => {
    const plate = shown.find((shownPlate) => shownPlate.chapter === chapter);
    return plate ? interludePlate(plate, input.placeNames[plate.placeId]) : null;
  };
  const records = entries
    .filter((entry) => hasText(entry.title) && hasText(entry.told))
    .slice(-4)
    .map((entry) => ({
      chapter: entry.number,
      heading: fill(entry.title, input.readerName),
      toldLine: fill(entry.told, input.readerName),
      miniature: miniatureFor(entry.number),
    }));

  return { passage, plate: passagePlate, letter, people, stops, records };
}
