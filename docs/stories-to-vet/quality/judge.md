> **Not verified by a live run.** These stories and the judge result in `judge.md` and `stats.md` were written before the final settings landed (`9588627`): they used chapter ranges of 1,400 to 1,800 words (ending 1,600 to 2,000) and the writer was sent the book's numeric cadence line. What landed is chapter 1,200 to 1,600 (ending 1,400 to 1,800) and no numeric cadence line (the anchor passage, "match its cadence, not its events" and the cap on narration without speech are kept). Neither change has had a live run; the longer-stories 10-chapter story is the first real check of them.

# Blind judge: old chapters against new chapters from the same plan and route

`npm run prose-judge` (judge `gpt-6.2-sol`, medium reasoning, one call per world). The judge saw four paragraphs of the book as a reference and six chapters lettered in a shuffled order (the three before and the three after), marked each for voice (1 to 5, against the book), craft (1 to 5) and print / work / reject, and ranked all six. It was not told which were which; letters were matched afterwards. One judge per world, three chapters a side, so read it as a signal and not a measurement. Cost $0.135. Pairs: Holmes and Pride and Prejudice against `novel-first/1` and `novel-first/2`; Styles against `styles-before.md`.

| World | Side | Chapters | Voice | Craft | print / work / reject | Mean rank |
|---|---|---|---|---|---|---|
| The Adventures of Sherlock Holmes | old | 3 | 2.7 | 3.7 | 2 / 1 / 0 | 2.7 of 6 |
| The Adventures of Sherlock Holmes | new | 3 | 2.7 | 2.7 | 0 / 2 / 1 | 4.3 of 6 |
| Pride and Prejudice | old | 3 | 4.0 | 4.0 | 1 / 2 / 0 | 3.7 of 6 |
| Pride and Prejudice | new | 3 | 4.0 | 3.7 | 1 / 2 / 0 | 3.3 of 6 |
| The Mysterious Affair at Styles | old | 3 | 3.0 | 3.7 | 1 / 2 / 0 | 2.3 of 6 |
| The Mysterious Affair at Styles | new | 3 | 2.7 | 2.3 | 0 / 2 / 1 | 4.7 of 6 |

Judge cost: $0.135

## Reading it

- **Voice did not drop**: 2.7 to 2.7 (Holmes), 4.0 to 4.0 (Pride and Prejudice), 3.0 to 2.7 (Styles).
- **Craft did**: 3.7 to 2.7 (Holmes), 3.7 to 2.3 (Styles), 4.0 to 3.7 (Pride and Prejudice), and the new Holmes and Styles chapter that ends the story were each rejected. The judge's notes name the same fault again and again in the new chapters: repeated handling of the same object, line-by-line dictation, "a long account of receipts", a scene that restarts after it has ended. That is what a chapter 25 to 30% longer, and with half its words in speech, does when its plan holds the same beats. The new Pride and Prejudice chapter 2 was ranked a "print" with voice 5.
- The old chapters were scored on the same page, so the comparison is fair in what it shows, but the length is a confound: the new chapters are 25 to 30% longer by design.
