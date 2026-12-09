// The mystery playbook, written by hand and independent of any world (plan/story-creator.md, "Playbooks").
// S1 has one length: a short story of three chapters and two choices.

export const MYSTERY = {
  id: "mystery",
  question: 'A "who did it, and why?" question about one wrong done in this world: a theft, a disappearance, a forgery, a death.',
  roles: `- culprit: did it, for a motive the world makes plausible, by a means the world allows.
- false suspect: someone the reader will reasonably suspect, with a real reason to look guilty and an innocent explanation kept for the end.
- accomplice or witness (optional): knows part of the truth.
- ally (optional): someone from the world who can help, such as a detective, but cannot solve it for the protagonist.
- pressure (optional): someone dangerous who wants the protagonist to stop.`,
  acts: `1. Setup: the wrong is discovered or brought to the protagonist; the stakes for the protagonist are clear; a hook into the investigation.
2. Investigation: the protagonist follows one course of inquiry, chosen by the reader, and finds clues by it. The false suspect looks worse. A hook that tightens the screw.
3. Reckoning: the outcome of the reader's last choice, and a short closing passage; the truth is told only if the protagonist solves it, and stays hidden from them and the reader if they fail. Its kind (solved, unproven, wrong accusation, culprit escaped, protagonist caught) is decided by rules from what the reader chose and found.`,
  beats: `- After chapter 1, offer three courses of inquiry, each a different kind of risk (danger, a person warned, a lost chance), each finding different clues. No course finds everything.
- After chapter 2, offer accusations (the culprit, the false suspect, and perhaps an accomplice), a way to wait, and a risky way to look further. Accusing the culprit is proven only with enough clues found.
- Fair play: every part of the truth is found through at least one course, and at least one route solves it. At least one route fails.`,
  telling: "Mystery: dwell on observable detail, because the reader is invited to reason. A clue is placed in plain sight among other details, given no more weight than they are, and never explained when it is planted. Suspicion should fall on more than one person. Questions the brief keeps open stay open.",
} as const;
