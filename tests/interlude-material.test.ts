import { describe, expect, it } from "vitest";
import {
  selectInterludeMaterial,
  type InterludeConfirmedChapter,
  type InterludeMaterialInput,
} from "@/app/t/[slug]/read/interlude-material";

const chapterA: InterludeConfirmedChapter = {
  number: 1,
  heading: "The Archive",
  acceptedChoice: { id: "leave-ledger", told: "You leave Mara's ledger in the archive." },
  sections: [
    { form: "prose", teller: null },
    { form: "letter", teller: "Mara Vane" },
  ],
  paragraphs: [
    { id: "a-place", kind: "prose", section: 0, place: "archive", text: "Rain tapped at the high archive windows." },
    { id: "a-memory", kind: "prose", section: 0, text: "Mara kept the lamp lit until the last train passed." },
    { id: "letter-heading", kind: "heading", section: 1, text: "Mara Vane" },
    { id: "letter-date", kind: "date", section: 1, text: "4 March" },
    { id: "letter-salutation", kind: "salutation", section: 1, text: "Dear Elin," },
    { id: "letter-body", kind: "prose", section: 1, text: "I have kept the key where you left it." },
    { id: "letter-signature", kind: "signature", section: 1, text: "Mara" },
    { id: "after-letter", kind: "prose", section: 1, text: "The narrator's line is not part of the letter." },
  ],
};

const archiveReference: InterludeMaterialInput["displayedPlaces"][number] = {
  chapter: 1,
  section: 0,
  placeId: "archive",
  placeName: "The Archive",
  plate: { src: "/already-shown/archive.webp", alt: "Rain-dark windows in the archive." },
};

const input: InterludeMaterialInput = {
  readHistory: [chapterA],
  journalPeople: [{ name: "Mara Vane", entryKey: "Mara Vane" }],
  displayedPlaces: [archiveReference],
  readEnding: null,
};

const notInConfirmedHistory = {
  partialB: {
    revealedParagraph: "B_PARAGRAPH_ALREADY_PARTLY_REVEALED",
    unrevealedSuffix: "B_SUFFIX_NOT_READ",
    complete: false,
    chosen: null,
  },
  siblingC: {
    paragraph: "SIBLING_C_ONLY",
    route: "an unchosen alternate route",
  },
  futureName: "Future Person",
};

describe("selectInterludeMaterial", () => {
  it("returns only confirmed, read-route material and preserves a typed letter", () => {
    const fixture = {
      confirmedReadHistory: [chapterA],
      partlyRevealedB: notInConfirmedHistory.partialB,
      siblingC: notInConfirmedHistory.siblingC,
      futureName: notInConfirmedHistory.futureName,
    };
    const result = selectInterludeMaterial({ ...input, readHistory: fixture.confirmedReadHistory });
    const serialized = JSON.stringify(result);

    expect(serialized).not.toContain(fixture.partlyRevealedB.revealedParagraph);
    expect(serialized).not.toContain(fixture.partlyRevealedB.unrevealedSuffix);
    expect(serialized).not.toContain(fixture.siblingC.paragraph);
    expect(serialized).not.toContain(fixture.futureName);
    expect(result.passage).toEqual({
      chapter: 1,
      text: "Mara kept the lamp lit until the last train passed.",
      source: "paragraph",
      placeName: "The Archive",
    });
    expect(result.plate).toEqual({
      src: "/already-shown/archive.webp",
      alt: "Rain-dark windows in the archive.",
      placeName: "The Archive",
    });
    expect(result.letter).toEqual({
      chapter: 1,
      attribution: "Mara Vane",
      lines: [
        { kind: "heading", text: "Mara Vane" },
        { kind: "date", text: "4 March" },
        { kind: "salutation", text: "Dear Elin," },
        { kind: "prose", text: "I have kept the key where you left it." },
        { kind: "signature", text: "Mara" },
      ],
    });
    expect(result.letter?.lines.map((line) => line.text).join(" ")).not.toContain("The narrator's line");
    expect(result.people).toEqual([{ name: "Mara Vane", entryKey: "Mara Vane" }]);
    expect(result.stops).toEqual([
      {
        chapter: 1,
        placeName: "The Archive",
        plate: {
          src: "/already-shown/archive.webp",
          alt: "Rain-dark windows in the archive.",
          placeName: "The Archive",
        },
        toldLine: "You leave Mara's ledger in the archive.",
      },
    ]);
    expect(result.records).toEqual([
      {
        chapter: 1,
        heading: "The Archive",
        toldLine: "You leave Mara's ledger in the archive.",
        miniature: {
          src: "/already-shown/archive.webp",
          alt: "Rain-dark windows in the archive.",
          placeName: "The Archive",
        },
      },
    ]);
  });

  it("uses the last confirmed history during an optimistic or rejected choice and never imports a sibling route", () => {
    const optimisticTold = "OPTIMISTIC_B_CHOICE";
    const rejectedTold = "REJECTED_B_CHOICE";
    const sibling = notInConfirmedHistory.siblingC.paragraph;
    const partial = notInConfirmedHistory.partialB.unrevealedSuffix;
    const confirmedHistory = [chapterA];

    // Reader's picked value, refusal note and sibling route are deliberately not members of confirmedHistory.
    const duringOptimisticChoice = selectInterludeMaterial({ ...input, readHistory: confirmedHistory });
    const afterRejectedChoice = selectInterludeMaterial({ ...input, readHistory: confirmedHistory });
    const serialized = JSON.stringify(duringOptimisticChoice);

    expect(afterRejectedChoice).toEqual(duringOptimisticChoice);
    expect(serialized).not.toContain(optimisticTold);
    expect(serialized).not.toContain(rejectedTold);
    expect(serialized).not.toContain(sibling);
    expect(serialized).not.toContain(partial);
    expect(duringOptimisticChoice.records.map((record) => record.chapter)).toEqual([1]);
  });

  it("deduplicates repeated places in reading order and caps people at three", () => {
    const repeatedWithPlate = {
      ...archiveReference,
      chapter: 1,
      plate: { src: "/archive-later.webp", alt: "The same archive, shown later." },
    };
    const result = selectInterludeMaterial({
      ...input,
      journalPeople: [
        { name: "Mara Vane", entryKey: "Mara Vane" },
        { name: "Elin Ash", entryKey: "Elin Ash" },
        { name: "Dr. Corder", entryKey: "Dr. Corder" },
        { name: "Mrs. Vane", entryKey: "Mrs. Vane" },
        { name: "Mara Vane", entryKey: "duplicate" },
      ],
      displayedPlaces: [
        { ...archiveReference, plate: null },
        repeatedWithPlate,
      ],
    });

    expect(result.people).toEqual([
      { name: "Mara Vane", entryKey: "Mara Vane" },
      { name: "Elin Ash", entryKey: "Elin Ash" },
      { name: "Dr. Corder", entryKey: "Dr. Corder" },
    ]);
    expect(result.stops).toHaveLength(1);
    expect(result.stops[0]).toMatchObject({
      chapter: 1,
      placeName: "The Archive",
      plate: { src: "/archive-later.webp", placeName: "The Archive" },
      toldLine: chapterA.acceptedChoice.told,
    });
  });

  it("uses the told line when no compact prose paragraph fits, and empty values when unavailable", () => {
    const noCompactPassage: InterludeConfirmedChapter = {
      ...chapterA,
      sections: [{ form: "prose", teller: null }],
      paragraphs: [
        {
          id: "too-long",
          text: "long ".repeat(100),
        },
      ],
    };
    const fallback = selectInterludeMaterial({
      ...input,
      readHistory: [noCompactPassage],
      journalPeople: [],
      displayedPlaces: [{ ...archiveReference, plate: null }],
    });
    expect(fallback.passage).toEqual({
      chapter: 1,
      text: chapterA.acceptedChoice.told,
      source: "told-line",
      placeName: null,
    });
    expect(fallback.plate).toBeNull();

    expect(
      selectInterludeMaterial({
        readHistory: [],
        journalPeople: [],
        displayedPlaces: [],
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

  it("adds a bound ending only when the caller marks it fully read", () => {
    const readEnding = {
      read: true as const,
      number: 2,
      heading: "The Last Door",
      line: "The door opened before morning.",
      epilogue: [{ id: "ending-prose", kind: "prose" as const, text: "Morning came quietly to the house." }],
    };
    const beforeRead = selectInterludeMaterial({ ...input, readEnding: null });
    const afterRead = selectInterludeMaterial({ ...input, readEnding });

    expect(JSON.stringify(beforeRead)).not.toContain(readEnding.line);
    expect(afterRead.records.at(-1)).toEqual({
      chapter: 2,
      heading: "The Last Door",
      toldLine: readEnding.line,
      miniature: null,
    });
    expect(afterRead.passage).toEqual({
      chapter: 2,
      text: "Morning came quietly to the house.",
      source: "paragraph",
      placeName: null,
    });
  });

  it("keeps only the latest four completed records", () => {
    const readHistory = Array.from({ length: 5 }, (_, index): InterludeConfirmedChapter => ({
      number: index + 1,
      heading: `Chapter ${index + 1}`,
      acceptedChoice: { id: `choice-${index + 1}`, told: `Accepted turn ${index + 1}.` },
      paragraphs: [],
    }));
    const result = selectInterludeMaterial({ ...input, readHistory });

    expect(result.records.map((record) => record.chapter)).toEqual([2, 3, 4, 5]);
  });
});
