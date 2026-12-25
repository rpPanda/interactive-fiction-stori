import { describe, expect, it } from "vitest";
import {
  interludePlateAssignments,
  selectInterludeMaterial,
  shownInterludePlates,
  type InterludeChapter,
  type InterludeMaterialInput,
} from "@/app/t/[slug]/read/interlude-material";
import type { Place } from "@/lib/reading-text";

const chapter = (over: Partial<InterludeChapter> = {}): InterludeChapter => ({
  number: 1,
  title: "The Archive of {first}",
  paragraphs: [],
  complete: true,
  chosen: { id: "leave-ledger", told: "You leave Mara's ledger with {first}." },
  ...over,
});

const chapterA = chapter({
  sections: [
    { form: "prose", teller: null },
    { form: "letter", teller: "Mara Vane" },
  ],
  paragraphs: [
    { id: "a-intro", text: "The archive windows darkened.", place: "archive", meets: ["Mara Vane"], section: 0 },
    { id: "a-memory", text: "{first} kept the lamp lit until the last train passed.", section: 0 },
    { id: "letter-heading", text: "Mara Vane", kind: "heading", section: 1 },
    { id: "letter-salutation", text: "Dear {first},", kind: "salutation", section: 1 },
    { id: "letter-body", text: "I have kept the key for {name}.", kind: "prose", section: 1 },
    { id: "letter-signature", text: "Mara", kind: "signature", section: 1 },
    { id: "after-letter", text: "Narration after the signature.", kind: "prose", section: 1 },
  ],
});

const input: InterludeMaterialInput = {
  chapters: [chapterA],
  readerName: "Dr. Mira Vale",
  journalNames: ["Mara Vane", "Celia Cross"],
  placeNames: { archive: "The Archive", unmarked: "The Unmarked Room" },
  shownPlates: [
      {
        chapter: 1,
        section: 0,
        placeId: "archive",
      src: "/archive.webp",
      alt: "Rain-dark windows.",
      placeName: "The Archive",
      width: 1536,
        height: 1024,
        unoptimized: true,
      },
      {
        chapter: 1,
        section: 0,
        placeId: "unmarked",
        src: "/unmarked.webp",
        alt: "UNMARKED_IMAGE_ALT",
        placeName: "The Unmarked Room",
        width: 800,
        height: 600,
        unoptimized: true,
      },
      {
        chapter: 2,
      section: 0,
      placeId: "unmarked",
      src: "/unmarked.webp",
      alt: "UNMARKED_IMAGE_ALT",
      placeName: "The Unmarked Room",
      width: 800,
      height: 600,
      unoptimized: true,
    },
  ],
  readEnding: null,
};

describe("interlude material", () => {
  it("filters an incomplete current chapter, sibling-only journal names, and unmarked shown plates", () => {
    const current = chapter({
      number: 2,
      title: "The Unfinished Room",
      complete: false,
      chosen: null,
      paragraphs: [
        { id: "b-partial", text: "B_REVEALED_PREFIX", place: "unmarked" },
        { id: "b-hidden", text: "B_SUFFIX_NOT_READ" },
      ],
    });
    const completeButUnchosen = chapter({
      number: 3,
      title: "The Unchosen Chapter",
      chosen: null,
      paragraphs: [{ id: "not-chosen", text: "NO_ACCEPTED_CHOICE" }],
    });
    const pendingInput = {
      ...input,
      chapters: [chapterA, current, completeButUnchosen],
      picked: { chapter: 2, told: "OPTIMISTIC_PICKED_CHOICE" },
    };
    const result = selectInterludeMaterial(pendingInput);
    const serialized = JSON.stringify(result);

    expect(serialized).not.toContain("B_REVEALED_PREFIX");
    expect(serialized).not.toContain("B_SUFFIX_NOT_READ");
    expect(serialized).not.toContain("Celia Cross");
    expect(serialized).not.toContain("NO_ACCEPTED_CHOICE");
    expect(serialized).not.toContain("OPTIMISTIC_PICKED_CHOICE");
    expect(serialized).not.toContain("unmarked.webp");
    expect(serialized).not.toContain("UNMARKED_IMAGE_ALT");
    expect(result.people).toEqual(["Mara Vane"]);
    expect(result.passage).toEqual({
      chapter: 1,
      text: "Mira kept the lamp lit until the last train passed.",
      source: "paragraph",
    });
    expect(result.plate).toMatchObject({
      src: "/archive.webp",
      alt: "Rain-dark windows.",
      placeName: "The Archive",
      width: 1536,
      height: 1024,
      unoptimized: true,
    });
  });

  it("requires the whole trimmed journal name, without surname guessing", () => {
    const peopleChapter = chapter({
      paragraphs: [{ id: "names", text: "Mara Vane arrived; Vane looked back.", meets: ["Jon Bell"] }],
    });
    const people = selectInterludeMaterial({
      ...input,
      chapters: [peopleChapter],
      journalNames: ["Mara Vane", "Lydia Vane", "Ada Byron ", "   ", "Jon Bell"],
      shownPlates: [],
    }).people;

    expect(people).toEqual(["Mara Vane", "Jon Bell"]);
  });

  it("preserves typed signed letters through the signature and fills reader placeholders", () => {
    const result = selectInterludeMaterial(input);

    expect(result.letter).toEqual({
      chapter: 1,
      attribution: "Mara Vane",
      lines: [
        { kind: "heading", text: "Mara Vane" },
        { kind: "salutation", text: "Dear Mira," },
        { kind: "prose", text: "I have kept the key for Dr. Mira Vale." },
        { kind: "signature", text: "Mara" },
      ],
    });
    expect(result.letter?.lines.map((line) => line.text).join(" ")).not.toContain("Narration after the signature");
    expect(result.records[0]).toMatchObject({
      heading: "The Archive of Mira",
      toldLine: "You leave Mara's ledger with Mira.",
    });
    expect(result.stops[0]?.toldLine).toBe("You leave Mara's ledger with Mira.");
  });

  it("omits an unsigned letter even when narration follows it", () => {
    const unsigned = chapter({
      sections: [{ form: "letter", teller: "Mara Vane" }],
      paragraphs: [
        { id: "heading", text: "Mara Vane", kind: "heading", section: 0 },
        { id: "body", text: "UNSIGNED_LETTER_BODY", kind: "prose", section: 0 },
        { id: "narration", text: "TRAILING_NARRATION", kind: "prose", section: 0 },
      ],
    });
    expect(selectInterludeMaterial({ ...input, chapters: [unsigned] }).letter).toBeNull();
  });

  it("searches older confirmed chapters for prose before falling back to the newest told line", () => {
    const older = chapter({
      paragraphs: [{ id: "old-prose", text: "A compact paragraph from the earlier chapter." }],
    });
    const newer = chapter({
      number: 2,
      title: "Later",
      chosen: { id: "next", told: "The newest turn belongs to {first}." },
      paragraphs: [{ id: "long", text: "too long ".repeat(50) }],
    });
    const material = selectInterludeMaterial({ ...input, chapters: [older, newer], shownPlates: [] });
    expect(material.passage).toEqual({
      chapter: 1,
      text: "A compact paragraph from the earlier chapter.",
      source: "paragraph",
    });

    const noPassage = selectInterludeMaterial({
      ...input,
      chapters: [chapter({ paragraphs: [] }), newer],
      shownPlates: [],
    });
    expect(noPassage.passage).toEqual({
      chapter: 2,
      text: "The newest turn belongs to Mira.",
      source: "told-line",
    });
  });

  it("replays chapter/part/place frequencies and excludes failed plates", () => {
    const chapters = [
      chapter({ paragraphs: [{ id: "one", text: "One.", place: "one" }] }),
      chapter({ number: 2, part: 1, paragraphs: [{ id: "two", text: "Two.", place: "two" }] }),
      chapter({ number: 3, part: 2, paragraphs: [{ id: "three", text: "Three.", place: "three" }] }),
      chapter({ number: 4, complete: false, chosen: null, paragraphs: [{ id: "four", text: "Four.", place: "four" }] }),
    ];
    const places: Record<string, Place> = Object.fromEntries(
      ["one", "two", "three", "four"].map((id) => [
        id,
        { name: id, subject: id, plate: { src: `/${id}.webp`, alt: id, width: 20, height: 10 } },
      ]),
    );

    const byPart = shownInterludePlates(chapters, places, "part");
    expect(byPart.map((plate) => plate.placeId)).toEqual(["one", "three"]);
    expect(byPart[0]).toMatchObject({ src: "/one.webp", unoptimized: true, width: 20, height: 10 });

    const afterFailure = shownInterludePlates(chapters, places, "part", new Set(["/one.webp"]));
    expect(afterFailure.map((plate) => plate.placeId)).toEqual(["three"]);
  });

  it("assigns shared-place plates in document order across sectioned and plain chapters", () => {
    const places: Record<string, Place> = {
      archive: {
        name: "The Archive",
        subject: "Archive",
        plate: { src: "/archive.webp", alt: "Archive.", width: 40, height: 30 },
      },
    };
    const sectioned = chapter({
      paragraphs: [{ id: "sectioned-arrival", text: "The archive.", place: "archive", section: 0 }],
      sections: [{ form: "prose", teller: null }],
    });
    const plain = chapter({
      number: 2,
      paragraphs: [{ id: "plain-arrival", text: "The archive again.", place: "archive" }],
    });
    const assignments = interludePlateAssignments(
      [sectioned, plain],
      places,
      "place",
    );

    expect(assignments.map(({ chapter, paragraphId }) => ({ chapter, paragraphId }))).toEqual([
      { chapter: 1, paragraphId: "sectioned-arrival" },
    ]);
    expect(shownInterludePlates([sectioned, plain], places, "place").map(({ chapter, placeId }) => ({ chapter, placeId }))).toEqual([
      { chapter: 1, placeId: "archive" },
    ]);
  });

  it("does not let document-inside paragraphs take a plate before the signature", () => {
    const places: Record<string, Place> = {
      archive: {
        name: "The Archive",
        subject: "Archive",
        plate: { src: "/archive.webp", alt: "Archive.", width: 40, height: 30 },
      },
    };
    const block = {
      number: 1,
      sections: [{ form: "letter" as const, teller: "Mara Vane" }],
      paragraphs: [
        { id: "document-body", text: "Inside the letter.", kind: "prose" as const, section: 0, place: "archive" },
        { id: "signature", text: "Mara", kind: "signature" as const, section: 0 },
        { id: "narration", text: "Outside the letter.", kind: "prose" as const, section: 0, place: "archive" },
      ],
    };

    expect(interludePlateAssignments([block], places, "place").map(({ paragraphId }) => paragraphId)).toEqual(["narration"]);
  });

  it("counts failed arrivals and includes supplied partial and epilogue blocks in order", () => {
    const places: Record<string, Place> = {
      failed: { name: "Failed", subject: "Failure", plate: { src: "/failed.webp", alt: "Failed.", width: 40, height: 30 } },
      later: { name: "Later", subject: "Later", plate: { src: "/later.webp", alt: "Later.", width: 40, height: 30 } },
      ending: { name: "Ending", subject: "Ending", plate: { src: "/ending.webp", alt: "Ending.", width: 40, height: 30 } },
    };
    const blocks = [
      {
        number: 1,
        part: 1,
        paragraphs: [
          { id: "partial-first", text: "Shown so far.", place: "failed" },
          { id: "partial-repeat", text: "Still shown.", place: "failed" },
          { id: "partial-next", text: "Also shown.", place: "later" },
        ],
      },
      { number: 1, part: 1, paragraphs: [{ id: "epilogue", text: "Epilogue.", place: "ending" }] },
    ];
    const assignments = interludePlateAssignments(blocks, places, "place", new Set(["/failed.webp"]));

    expect(assignments.map(({ paragraphId, failed }) => ({ paragraphId, failed }))).toEqual([
      { paragraphId: "partial-first", failed: true },
      { paragraphId: "partial-next", failed: false },
      { paragraphId: "epilogue", failed: false },
    ]);
  });

  it("replays a read ending's epilogue through shownInterludePlates", () => {
    const places: Record<string, Place> = {
      ending: { name: "Ending", subject: "Ending", plate: { src: "/ending.webp", alt: "Ending.", width: 40, height: 30 } },
    };
    const ending = {
      read: true as const,
      number: 1,
      title: "The End",
      paragraphs: [],
      line: "The end.",
      epilogue: [{ id: "ending-place", text: "The house.", place: "ending" }],
    };

    expect(shownInterludePlates([], places, "place", new Set(), ending)).toMatchObject([
      { chapter: 1, placeId: "ending", src: "/ending.webp" },
    ]);
  });

  it("deduplicates marked stops and keeps only shown plates and the read ending", () => {
    const repeated = chapter({
      number: 2,
      paragraphs: [{ id: "again", text: "The archive again.", place: "archive" }],
    });
    const ending = {
      read: true as const,
      number: 3,
      title: "The End of {first}",
      part: 1,
      paragraphs: [],
      line: "Mara found {first} before dawn.",
      epilogue: [{ id: "end-prose", text: "The house was quiet." }],
    };
    const result = selectInterludeMaterial({ ...input, chapters: [chapterA, repeated], readEnding: ending });

    expect(result.stops).toEqual([
      {
        chapter: 1,
        placeName: "The Archive",
        toldLine: "You leave Mara's ledger with Mira.",
        plate: expect.objectContaining({ src: "/archive.webp", unoptimized: true }),
      },
    ]);
    expect(result.records.at(-1)).toMatchObject({
      chapter: 3,
      heading: "The End of Mira",
      toldLine: "Mara found Mira before dawn.",
      miniature: null,
    });
  });

  it("returns one obvious empty value for every unavailable field", () => {
    expect(
      selectInterludeMaterial({
        chapters: [],
        readerName: "Mira",
        journalNames: ["Celia Cross"],
        placeNames: {},
        shownPlates: [],
        readEnding: null,
      }),
    ).toEqual({
      passage: null,
      plate: null,
      letter: null,
      people: [],
      stops: [],
      records: [],
    });
  });

  it("keeps only the latest four accepted chapter records", () => {
    const chapters = Array.from({ length: 5 }, (_, index) =>
      chapter({
        number: index + 1,
        title: `Chapter ${index + 1}`,
        chosen: { id: `choice-${index + 1}`, told: `Turn ${index + 1}.` },
      }),
    );
    expect(selectInterludeMaterial({ ...input, chapters, shownPlates: [] }).records.map((record) => record.chapter)).toEqual([2, 3, 4, 5]);
  });
});
