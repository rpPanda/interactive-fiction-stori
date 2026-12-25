import type { Paragraph, SectionView } from "@/lib/story";

const PASSAGE_MAX_CHARS = 360;

export type InterludePlate = { src: string; alt: string; placeName: string };

/** A chapter on the confirmed route that was completed and read before its choice was accepted. */
export type InterludeConfirmedChapter = {
  number: number;
  heading: string;
  acceptedChoice: { id: string; told: string };
  paragraphs: readonly Paragraph[];
  sections?: readonly SectionView[];
};

/** A bound ending; callers provide it only after the ending has been fully read. */
export type InterludeReadEnding = {
  read: true;
  number: number;
  heading: string;
  line: string;
  epilogue: readonly Paragraph[];
  sections?: readonly SectionView[];
};

export type InterludeMaterialInput = {
  /** Only completed, read chapters on the chosen route with accepted choices, in reading order; never include `picked`. */
  readHistory: readonly InterludeConfirmedChapter[];
  /** People already shown as entries in the existing journal; entryKey is the key used to open that entry. */
  journalPeople: readonly { name: string; entryKey: string }[];
  /** Places actually shown in readHistory or the read ending, in reading order. */
  displayedPlaces: readonly {
    chapter: number;
    section: number | null;
    placeId: string;
    placeName: string;
    /** Present only for an image already displayed successfully. */
    plate: { src: string; alt: string } | null;
  }[];
  /** Null means the reader has not read a bound ending. */
  readEnding: InterludeReadEnding | null;
};

export type InterludePassage = {
  chapter: number;
  /** Exact paragraph (at most 360 characters) or exact accepted told line. */
  text: string;
  source: "paragraph" | "told-line";
  /** Null means no already-displayed place reference matched this passage's scene. */
  placeName: string | null;
};

export type InterludeLetter = {
  chapter: number;
  attribution: string;
  /** The typed lines of the document through its signature, in their original order and form. */
  lines: { kind: NonNullable<Paragraph["kind"]>; text: string }[];
};

export type InterludeStop = {
  chapter: number;
  placeName: string;
  /** Null means no plate for this stop was displayed. */
  plate: InterludePlate | null;
  /** Null means this safe chapter has no non-empty accepted told line. */
  toldLine: string | null;
};

export type InterludeRecord = {
  chapter: number;
  heading: string;
  toldLine: string;
  /** Null means no already-displayed miniature belongs to this chapter. */
  miniature: InterludePlate | null;
};

/**
 * Every field is always present: null means an unavailable single item, and [] means no available items.
 * A plate beside a passage is only returned when it belongs to that passage's displayed scene.
 */
export type InterludeMaterial = {
  passage: InterludePassage | null;
  plate: InterludePlate | null;
  letter: InterludeLetter | null;
  people: { name: string; entryKey: string }[];
  stops: InterludeStop[];
  records: InterludeRecord[];
};

type Segment = {
  number: number;
  heading: string;
  toldLine: string;
  paragraphs: readonly Paragraph[];
  sections?: readonly SectionView[];
};

const hasText = (text: string) => text.trim().length > 0;

function plateOf(place: InterludeMaterialInput["displayedPlaces"][number]): InterludePlate | null {
  if (!place.plate || !hasText(place.plate.src) || !hasText(place.placeName)) return null;
  return { src: place.plate.src, alt: place.plate.alt, placeName: place.placeName };
}

function isProse(segment: Segment, paragraph: Paragraph) {
  if ((paragraph.kind ?? "prose") !== "prose") return false;
  return (segment.sections?.[paragraph.section ?? 0]?.form ?? "prose") === "prose";
}

function scenePlaces(segment: Segment) {
  let placeId: string | undefined;
  let section: number | null = null;
  return segment.paragraphs.map((paragraph) => {
    const paragraphSection = paragraph.section ?? null;
    if (paragraphSection !== section) {
      section = paragraphSection;
      placeId = undefined;
    }
    const namedPlace = paragraph.place ?? paragraph.plate;
    if (namedPlace) placeId = namedPlace;
    return { paragraph, placeId, section: paragraphSection };
  });
}

function latestPlaceForScene(
  places: InterludeMaterialInput["displayedPlaces"],
  chapter: number,
  section: number | null,
  placeId: string | undefined,
) {
  if (!placeId) return undefined;
  for (let index = places.length - 1; index >= 0; index -= 1) {
    const place = places[index];
    if (place.chapter === chapter && place.section === section && place.placeId === placeId && hasText(place.placeName)) return place;
  }
  return undefined;
}

function letterIn(segment: Segment, sectionIndex: number): InterludeLetter | null {
  const section = segment.sections?.[sectionIndex];
  if (section?.form !== "letter") return null;
  const items = segment.paragraphs.filter((paragraph) => paragraph.section === sectionIndex);
  const lead = items.findIndex((paragraph) => paragraph.kind !== "break");
  if (lead < 0) return null;
  const signature = items.findLastIndex((paragraph) => paragraph.kind === "signature");
  const lines = items
    .slice(lead, signature >= lead ? signature + 1 : undefined)
    .filter((paragraph) => paragraph.kind === "break" || hasText(paragraph.text))
    .map((paragraph) => ({ kind: paragraph.kind ?? "prose", text: paragraph.text }));
  const attribution =
    lines.find((line) => line.kind === "heading")?.text ??
    lines.findLast((line) => line.kind === "signature")?.text;
  if (!attribution || !hasText(attribution) || !lines.length) return null;
  return { chapter: segment.number, attribution, lines };
}

/**
 * Selects only from the caller's confirmed read history and already-displayed references.
 * Optimistic choice labels are deliberately not an input; rejected or pending choices therefore cannot enter the result.
 */
export function selectInterludeMaterial(input: InterludeMaterialInput): InterludeMaterial {
  const readHistory: Segment[] = input.readHistory.map((chapter) => ({
    number: chapter.number,
    heading: chapter.heading,
    toldLine: chapter.acceptedChoice.told,
    paragraphs: chapter.paragraphs,
    sections: chapter.sections,
  }));
  const lastReadNumber = readHistory.at(-1)?.number ?? 0;
  const ending = input.readEnding?.read && input.readEnding.number > lastReadNumber ? input.readEnding : null;
  const segments: Segment[] = [
    ...readHistory,
    ...(ending
      ? [{
          number: ending.number,
          heading: ending.heading,
          toldLine: ending.line,
          paragraphs: ending.epilogue,
          sections: ending.sections,
        }]
      : []),
  ];
  const segmentByNumber = new Map(segments.map((segment) => [segment.number, segment]));
  const allowedChapters = new Set(segmentByNumber.keys());
  const displayedPlaces = input.displayedPlaces.filter(
    (place) => allowedChapters.has(place.chapter) && hasText(place.placeId) && hasText(place.placeName),
  );

  let passage: InterludePassage | null = null;
  let passagePlate: InterludePlate | null = null;
  for (let segmentIndex = segments.length - 1; segmentIndex >= 0 && !passage; segmentIndex -= 1) {
    const segment = segments[segmentIndex];
    const scenes = scenePlaces(segment);
    for (let paragraphIndex = scenes.length - 1; paragraphIndex >= 0; paragraphIndex -= 1) {
      const scene = scenes[paragraphIndex];
      const text = scene.paragraph.text;
      if (!isProse(segment, scene.paragraph) || !hasText(text) || text.length > PASSAGE_MAX_CHARS) continue;
      const place = latestPlaceForScene(displayedPlaces, segment.number, scene.section, scene.placeId);
      passage = {
        chapter: segment.number,
        text,
        source: "paragraph",
        placeName: place?.placeName ?? null,
      };
      passagePlate = place ? plateOf(place) : null;
      break;
    }
    if (!passage && hasText(segment.toldLine)) {
      passage = { chapter: segment.number, text: segment.toldLine, source: "told-line", placeName: null };
    }
  }

  let letter: InterludeLetter | null = null;
  for (let segmentIndex = segments.length - 1; segmentIndex >= 0 && !letter; segmentIndex -= 1) {
    const segment = segments[segmentIndex];
    for (let sectionIndex = (segment.sections?.length ?? 0) - 1; sectionIndex >= 0; sectionIndex -= 1) {
      letter = letterIn(segment, sectionIndex);
      if (letter) break;
    }
  }

  const people: InterludeMaterial["people"] = [];
  const seenPeople = new Set<string>();
  for (const person of input.journalPeople) {
    if (!hasText(person.name) || !hasText(person.entryKey) || seenPeople.has(person.name)) continue;
    seenPeople.add(person.name);
    people.push({ name: person.name, entryKey: person.entryKey });
    if (people.length === 3) break;
  }

  const stops: InterludeStop[] = [];
  const stopByPlaceId = new Map<string, number>();
  for (const place of displayedPlaces) {
    const segment = segmentByNumber.get(place.chapter);
    if (!segment) continue;
    const plate = plateOf(place);
    const stop = {
      chapter: place.chapter,
      placeName: place.placeName,
      plate,
      toldLine: hasText(segment.toldLine) ? segment.toldLine : null,
    };
    const existingIndex = stopByPlaceId.get(place.placeId);
    if (existingIndex === undefined) {
      stopByPlaceId.set(place.placeId, stops.length);
      stops.push(stop);
    } else if (!stops[existingIndex].plate && plate) {
      // Keep the first visit's position, but use a later already-shown plate with its matching chapter line.
      stops[existingIndex] = stop;
    }
  }

  const plateByChapter = new Map<number, InterludePlate>();
  for (const place of displayedPlaces) {
    const plate = plateOf(place);
    if (plate) plateByChapter.set(place.chapter, plate);
  }
  const records = segments
    .filter((segment) => hasText(segment.heading) && hasText(segment.toldLine))
    .map((segment) => ({
      chapter: segment.number,
      heading: segment.heading,
      toldLine: segment.toldLine,
      miniature: plateByChapter.get(segment.number) ?? null,
    }))
    .slice(-4);

  return {
    passage,
    plate: passagePlate,
    letter,
    people,
    stops,
    records,
  };
}
