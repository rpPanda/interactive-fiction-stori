# Prose numbers: before and after

> **Not verified by a live run.** These stories and the judge result in `judge.md` and `stats.md` were written before the final settings landed (`9588627`): they used chapter ranges of 1,400 to 1,800 words (ending 1,600 to 2,000) and the writer was sent the book's numeric cadence line. What landed is chapter 1,200 to 1,600 (ending 1,400 to 1,800) and no numeric cadence line (the anchor passage, "match its cadence, not its events" and the cap on narration without speech are kept). Neither change has had a live run; the longer-stories 10-chapter story is the first real check of them.

Made by `npm run prose-stats` (no model calls). Dialogue is the share of words inside quotation marks; sentences are counted over the whole text, speech included; "no-speech run" is the longest stretch of words without a line of speech in any chapter; "stamp" counts chapters whose first sentence opens on the hour, the date or the clock.

## Before: the 12 stories already in `stories-to-vet/` (36 chapters, written before this change)

| story | chapters | wordsPerChapter | dialoguePct | sentenceMean | sentenceSd | longestNoDialogue | runsOver400 | stampOpenings | timeSkips | warnings |
|---|---|---|---|---|---|---|---|---|---|---|
| 11-holmes-solved.md | 3 | 1679 | 36.4 | 11.2 | 7.7 | 537 | 1 | 3 | 0 | 4 |
| 12-holmes-wrong.md | 3 | 1527 | 39.1 | 10.4 | 7.7 | 560 | 1 | 3 | 0 | 3 |
| 13-holmes-escaped.md | 3 | 1591 | 41.9 | 10.1 | 6.8 | 505 | 1 | 1 | 1 | 2 |
| 14-austen-caught.md | 3 | 1657 | 40.5 | 12.2 | 7.4 | 444 | 1 | 2 | 0 | 3 |
| 15-austen-unproven.md | 3 | 1640 | 50.8 | 11.5 | 7.5 | 435 | 1 | 3 | 0 | 3 |
| 21-holmes-hopeful.md | 3 | 1657 | 36.5 | 10.7 | 6.6 | 688 | 1 | 3 | 0 | 3 |
| 22-austen-dark.md | 3 | 1702 | 40.5 | 11.9 | 8.1 | 812 | 1 | 2 | 1 | 3 |
| 23-holmes-bittersweet.md | 3 | 1654 | 40.9 | 10 | 6.6 | 625 | 1 | 3 | 0 | 4 |
| 24-austen-hopeful-by-jane.md | 3 | 1707 | 40.6 | 11.9 | 8.7 | 567 | 1 | 2 | 0 | 2 |
| 31-austen-alternating.md | 3 | 1717 | 52 | 12.1 | 8.7 | 672 | 1 | 2 | 1 | 4 |
| 32-holmes-narrator.md | 3 | 1706 | 38.1 | 11.5 | 7.7 | 639 | 1 | 3 | 0 | 5 |
| 33-austen-time-jumps.md | 3 | 1882 | 49.3 | 12.9 | 8.1 | 878 | 1 | 3 | 1 | 5 |
| all | 36 | 1677 | 42.3 | 11.3 | 7.8 | 878 | 12 | 30 | 4 | 52 |

## After: the 3 stories in this folder (9 chapters)

Holmes and Pride and Prejudice are the same plan and route as `novel-first/1` and `novel-first/2`, so each pair differs only in the engine. Styles has no earlier story, so `styles-before.md` is the same plan and route written by the engine on `main` at `833d0bf`. Holmes and Pride and Prejudice were written under `telling.chapter` v10, Styles under v9 (the only difference is one sentence in the writer's system prompt, "the top of the range is a ceiling"; a rerun of Styles did not fit the spend cap).

| story | chapters | wordsPerChapter | dialoguePct | sentenceMean | sentenceSd | longestNoDialogue | runsOver400 | stampOpenings | timeSkips | warnings |
|---|---|---|---|---|---|---|---|---|---|---|
| 1-holmes-altered-order.md | 3 | 2017 | 52.3 | 8.4 | 5.7 | 661 | 1 | 0 | 0 | 4 |
| 2-austen-lucas-lodge.md | 3 | 2189 | 51.9 | 10.9 | 7.5 | 757 | 1 | 0 | 1 | 3 |
| 3-styles-red-envelope.md | 3 | 2186 | 52.2 | 8.2 | 5.7 | 394 | 0 | 0 | 1 | 5 |
| all | 9 | 2131 | 52.1 | 9.1 | 6.4 | 757 | 2 | 0 | 2 | 12 |

## Same plan and route, before and after (words per chapter; the third is the chapter that ends the story)

| Story | Before | After |
|---|---|---|
| Holmes, The Altered Order | 1,306 / 1,394 / 2,271 words; dialogue 43 / 38 / 32%; opens on a stamp in 3 of 3 | 1,614 / 1,687 / 2,751 words; dialogue 52 / 55 / 51%; stamps 0 of 3 |
| Pride and Prejudice, The Warning at Lucas Lodge | 1,382 / 1,404 / 2,320 words; dialogue 45 / 34 / 42%; stamps 2 of 3 | 1,733 / 2,007 / 2,826 words; dialogue 62 / 48 / 49%; stamps 0 of 3 |
| Styles, The Red Envelope | 1,400 / 1,139 / 2,408 words; dialogue 41 / 42 / 36%; stamps 1 of 3 | 1,912 / 1,710 / 2,936 words; dialogue 60 / 53 / 47%; stamps 0 of 3 |

Telling cost from `model_call` (a story and the chapters written ahead and not read): before about $0.24; after $0.277 to $0.294.

What the numbers say: the stamp openings are gone (30 of 36 chapters before; 0 of 9 after). Chapters run longer: the range in force is 1,400 to 1,800 (final 1,600 to 2,000), and ordinary chapters land inside the range or up to 12% over its top, and the chapter that ends the story lands 38 to 47% over. Dialogue rose from 42% to 52%, and sentences got shorter (11.3 to 9.1 words on average), which is the opposite of what the books' own numbers ask for in Pride and Prejudice (20.7 words) and Holmes (15.3); the cadence line did not move sentence length. The longest stretch without speech did not fall much, because it sits in the chapter that ends the story.
