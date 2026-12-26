// The words of the signed-out front page that are not read from the database: a sentence of a book beside a story written from it. The
// story's words are from a story-engine test run on 9 December 2026 (docs/stories-to-vet/novel-first); the book's own are Austen's, in
// the public domain. Kept in lib/ with the other catalogue copy, not in a page, because it is sample copy about a particular test
// story and the builder must not know which book it is reading.

/** A run of a passage. `mark` is "book" for a name the book has, "new" for one the story added. */
export type Run = { text: string; mark?: "book" | "new" };

export const SPREAD = {
  book: {
    label: "In the book",
    source: "Pride and Prejudice, Jane Austen, 1813",
    paragraphs: [
      [
        { text: "Sir William Lucas had been formerly in trade in Meryton, where he had made a tolerable fortune… he had removed with his family to a house about a mile from Meryton, denominated from that period " },
        { text: "Lucas Lodge", mark: "book" },
        { text: ", where he could think with pleasure of his own importance, and, unshackled by business, occupy himself solely in being civil to all the world." },
      ],
    ] satisfies Run[][],
  },
  story: {
    label: "Written for you",
    source: "The Warning at Lucas Lodge, chapter one",
    paragraphs: [
      [
        { text: "At nine o’clock on Monday morning, the breakfast-room at " },
        { text: "Lucas Lodge", mark: "book" },
        { text: " contained more company than was usual at that hour. Lady Lucas had invited " },
        { text: "Mrs. Fenwick", mark: "new" },
        { text: " to take tea with her. " },
        { text: "Sir William", mark: "book" },
        { text: " had given up his accustomed seat near the window." },
      ],
      [{ text: "Lady Lucas drew a folded paper from beside her plate." }],
    ] satisfies Run[][],
    letter: "“Madam, I advise you to withdraw your subscription until the Meryton school is closed.”",
  },
  caption: "Both passages are abridged. The story’s is from a test run on 9 December 2026.",
} as const;
