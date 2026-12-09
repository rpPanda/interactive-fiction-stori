// FROZEN COPY of the story engine as it was before the genre-neutral port (src/story at a08986a: plan v2, culprit, clues and
// proofNeeded). The golden test (tests/golden/golden.test.ts) holds the ported engine to this one, byte for byte. Do not
// edit it, and do not import it from src.
// The mystery playbook, written by hand and independent of any world (plan/story-creator.md, "Playbooks").
// S1 has one length: a short story of three chapters and two choices. It reads as a novel with choices, not a game:
// every route is a whole story, the truth always comes out, and what the choices cost is felt, never stated.

export const MYSTERY = {
  id: "mystery",
  /**
   * What a chapter of this kind is held to. A world's own voice may widen or narrow the dialogue share, the sentence
   * length and the longest stretch without speech (telling/cadence.ts); the lengths are the playbook's. The writer runs over what it is
   * told (ordinary chapters by about a tenth, the one that ends the story by about half), so these ranges land them near 1,350 and 2,300 words.
   */
  prose: {
    words: { chapter: [1200, 1600], final: [1400, 1800] },
    dialogue: [30, 60],
    sentenceMean: [9, 22],
    noDialogueCap: 400,
  },
  question: 'A "who did it, and why?" question about one wrong done in this world: a theft, a disappearance, a forgery, a death.',
  roles: `- culprit: did it, for a motive the world makes plausible, by a means the world allows.
- false suspect: someone the reader will reasonably suspect, with a real reason to look guilty and an innocent explanation kept for the end.
- accomplice or witness (optional): knows part of the truth.
- ally (optional): someone from the world who can help, such as a detective, but does not take the story away from the protagonist.
- pressure (optional): someone who wants the protagonist to leave it alone.`,
  acts: `1. Setup: the wrong is discovered or brought to the protagonist; what it means to them personally is clear; a hook into the story.
2. Inquiry: the protagonist follows one course, chosen by the reader, and comes upon things by it. The false suspect looks worse. A hook that draws the story tighter.
3. Reckoning: the outcome of the reader's last choice; the truth comes out, by the protagonist's own reasoning if they found enough, or by events if not; and a short closing passage. Every ending is a real ending. Its tone (hopeful, bittersweet or dark) is decided by rules from whom the protagonist named, whether they pieced it together, and what their choices cost along the way.`,
  beats: `- After each chapter, offer a mix of story moments: deeds, what the protagonist does or says ("Agnes keeps the letter to herself"), and courses, where the story goes ("Follow Tench to the docks"). Each leads somewhere different. Some cost something (a trust broken, a name talked of, someone hurt), which later chapters remember; the reader is never told which.
- After chapter 1, offer three courses or deeds of inquiry, each coming upon different things. None finds everything.
- After chapter 2, offer the reckoning: naming the culprit, naming the false suspect (and perhaps an accomplice), and a way to name no one (keeping silent, letting it be, going elsewhere with it).
- Fair play: every part of the truth can be found by some route, and the protagonist can piece it together on some route. Every route ends in a whole ending.`,
  telling: "Mystery, told as a novel: dwell on observable detail and on what people feel, because the reader is invited to reason and to care. A clue is placed in plain sight among other details, given no more weight than they are, and never explained when it is planted. Suspicion should fall on more than one person. Questions the brief keeps open stay open. The consequences of earlier choices show in how people act and what has changed, never as a tally.",
} as const;
