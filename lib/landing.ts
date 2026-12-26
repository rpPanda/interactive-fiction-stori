// The words of the signed-out front page that are not read from the database: one sentence of a book beside a story
// written from it, a page and a choice, three last lines, and the author's steps. The story passages and ending lines are
// from story-engine test runs on 9 December 2026 (docs/stories-to-vet/novel-first); two choice continuations are written by
// hand. The book's own words are Austen's, in the public domain. Kept in lib/ with the other catalogue copy, not in a page,
// because it is sample copy about particular test stories and the builder must not know which book it is reading.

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
        { text: " and Miss Pritchard to take tea with her before they went on to Meryton. " },
        { text: "Sir William", mark: "book" },
        { text: ", who considered a morning devoted to public usefulness very handsomely begun, had given up his accustomed seat near the window to Mrs. Fenwick." },
      ],
      [{ text: "Lady Lucas drew a folded paper from beside her plate. It was freshly creased, and had a small crown worked into the corner. It contained only a few lines." }],
    ] satisfies Run[][],
    letter: "“Madam, I advise you to withdraw your subscription until the Meryton school is closed.”",
  },
  notes: [
    { name: "Lucas Lodge", body: "is in the book: the house a mile from Meryton." },
    { name: "Sir William", body: "is in the book: Sir William Lucas." },
    { name: "Mrs. Fenwick", body: "is added by the story. The book does not have her." },
  ],
  caption: "Austen’s sentence is abridged. The story is from a test run on 9 December 2026.",
} as const;

export const CHOOSE = {
  page: {
    label: "Chapter one, the last page",
    title: "A Matter of Routine",
    text: "Her father picked up the sheet by its corners and carried it to the window. Agnes went to him. Beneath the destination, Grafton & Co., the surface of the paper appeared pale and rough, as though it had been disturbed; one stroke of the lettering crossed the rough place. The signed sheet had passed through several hands.",
  },
  question: "What happens next?",
  choices: [
    {
      option: "Go to Mr. Gresham’s office",
      continuation:
        "At ten o’clock Agnes carried the order into Mr. Gresham’s private office. Her father had asked her to make a copy of it for the proprietor, and she had brought it to the better light of the window while she looked for the letter-paper. Mr. Gresham’s typewriter stood upon a small table beside his desk. The cover had been drawn over the machine, but a sheet was still held in the roller.",
    },
    {
      option: "Agnes questions Mr. Rook",
      continuation:
        "Agnes turned to Mr. Rook, the order still held by its corners. She asked him to look at the destination, then waited while he bent toward the sheet. Her own eyes returned to the rough patch beneath Grafton & Co. The mark did not explain itself. She followed the lettering once more, from the first letter to the last, and held the paper still between them.",
    },
    {
      option: "Go out into the street",
      continuation:
        "Agnes took the sheet with her. Outside, she held it by the edges and read the destination again. The letters were the same in the open air as they had been at the window: Grafton & Co. She tilted the paper once, then again, watching the rough place catch the light. The mark stayed where it was. She folded the sheet away from it and went on.",
    },
  ],
  caption: "A sample of how a choice reads. The passage and the first continuation come from a story our engine wrote in a test; the other two are written by hand. Yours is written for you.",
} as const;

export const ENDINGS = [
  { tone: "Hopeful", line: "Agnes had her new post, though the five shillings were still missing from the household purse.", story: "The Altered Order" },
  { tone: "Bittersweet", line: "He could put right what the paper had nearly printed; there was no sentence he could write that would put Mrs. Hales back at her table of collars.", story: "The Retraction" },
  { tone: "Dark", line: "Miss Pritchard left Meryton to seek teaching elsewhere. The school did not reopen.", story: "The Warning at Lucas Lodge" },
] as const;

export const ENDINGS_CAPTION = "Sample endings. Each last line is from a story our engine wrote in a test on 9 December 2026.";

export const AUTHOR_STEPS = [
  { name: "Bring it in", body: "Upload it and confirm you have the rights." },
  { name: "Watch it read", body: "In our tests, reading a whole novel into a world took about half an hour." },
  { name: "Check what it found", body: "The people, the places, the story. Say what is wrong in your own words." },
  { name: "Publish it", body: "When you are ready, other readers can have a story set in your world." },
] as const;
