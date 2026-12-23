# Story quality: blind human scoring

Two stored stories, read without knowing where either came from, scored by a person. No model judges anything.

```
npx tsx scripts/story-quality-compare.ts --story <id> --story <id> --out <new dir> [--seed <text>] [--chapter-1]
```

Read `pages/A.md` and `pages/B.md`, score both, write the scores down, and only then open `key.json`. The output holds
story text and the key: keep it local and private, outside the repository or uncommitted. Never commit it.

To repeat a comparison, use the same two stories, seed and mode with a new output directory. A judge who has seen a key
is no longer blind to that pair.

## Scale

Score each criterion on its own, in whole numbers.

| Score | Meaning |
|---|---|
| 1 | Fails: it gets in the way of reading on |
| 2 | Weak: the faults are frequent |
| 3 | Adequate: it works, with nothing to remember |
| 4 | Good: mostly assured, with small faults |
| 5 | Excellent: you would point to it as an example |

For each score, note the line or moment that decided it.

## Criteria

| Criterion | What to judge | 1 looks like | 5 looks like |
|---|---|---|---|
| Hook and stakes | Do you want the next page, and know what can be lost? | Nothing pulls; no one stands to lose anything | A pressing question early, and a loss you can name and care about |
| Character depth | Do people want things and act like themselves? | Interchangeable voices that exist to deliver information | Distinct wants and contradictions that show in what they do |
| Causality | Does each event follow from earlier events and choices? | Things just happen; coincidence moves the plot | Each turn is caused, and often by the protagonist |
| Reader agency | Are the offered choices worth making, and do the taken ones matter? | Options that are the same, obvious or ignored | Different, tempting options with consequences you can see |
| Continuity | Are facts, places, time and knowledge consistent? | Contradictions you cannot miss | No slips; earlier details return correctly |
| Pacing | Does each scene earn its length? | Stalls, repeats or rushes past what matters | Room where it counts, speed where it does not |
| Voice | Is the prose particular and controlled? | Generic or overwrought; repeated tics | A consistent, specific voice suited to the story |
| Ending | Does it answer the story and grow out of what was done? | Abrupt, arbitrary or unresolved by accident | Earned, follows from the choices, and lands |

## Chapter-1 variant (`--chapter-1`)

Score the first seven criteria only, hook and stakes through voice. Do not score the ending, and do not penalise its
absence or anything a first chapter has no room to resolve. Judge reader agency on the choices offered, and causality
and continuity within the chapter.

## Score sheet

| Criterion | A | B | Deciding moment |
|---|---|---|---|
| Hook and stakes | | | |
| Character depth | | | |
| Causality | | | |
| Reader agency | | | |
| Continuity | | | |
| Pacing | | | |
| Voice | | | |
| Ending (full mode only) | | | |

Which would you rather keep reading, and why?
