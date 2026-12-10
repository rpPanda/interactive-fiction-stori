# S3 long: medium (about 10 chapters) and novel (about 20 chapters)

Written 10 December 2026. Builds on `plan/s3-build.md` (landed `83c8ed8`). Branch `build/s3-long`, merged into main. For the chapter counts now in force, see docs/ARCHITECTURE.md. OpenAI cap $7 for the whole job (report at $4, ask before $7).

## What a longer story is

The same story, with more chapters between the wrong and the reckoning. Everything that already holds still holds: every ending is real, hopeful by several routes, no risk labels, the four ways of telling, casting and bonds, the continuity check kept as it is.

| | Short | Medium | Novel |
|---|---|---|---|
| Chapters | 3 | 9 to 11 (about 10) | 18 to 22 (about 20) |
| Parts (the plan's acts) | none | 3 or 4 | 5 or 6 |
| Choices | after 1 and 2 | after every chapter but the last | the same |
| Offered after a chapter | up to 4 | up to 3 | up to 3 |
| Naming someone | after chapter 2 | after the second to last chapter only | the same |

## Plan shape (done in `plan.ts`, `terms.ts`)

- `acts` is one entry per chapter (`.min(3).max(24)`); `Action.after` is any chapter but the last.
- `parts` (new, optional): the parts a longer story is divided into, each `{title, from, to, purpose}`, covering every chapter in order. The director reads them for pacing.
- `length` (`short`, `medium`, `novel`) is recorded on the plan; the number of chapters must fit it (`LENGTH_CHAPTERS`).
- `lastChoice(plan)` is the chapter whose choice ends the story: the one after the second to last. Only it names someone; no clue can be found by it.
- Tone is still read by rule: the heavy-cost threshold scales with length (short 2, medium 4, novel 7), `proofNeeded` may reach 6.

## Re-planning at each act: how it is done, and why not at run time

The plan says the spine is planned coarsely and re-planned at each gate. At run time that would be one Terra call per offered branch per part, about $1 a story for each reader, and a wait at every part. So the detail is planned act by act **before** the reader begins, in the pool or on Ask for another:

1. **Spine** (one call): the cover, cast, fixed secrets, suspects, clues, parts with a purpose and the chapters' coarse beats, what each part's clues are, endings, the signature.
2. **One call per part, in parallel**: that part's chapter detail and the actions after each of its chapters, given the spine and nothing else of the other parts. A part uses flags only within itself; clues cross parts by key. The last part also holds the reckoning choice.
3. Code assembles the plan, checks it (rule checks, the headless state graph, spoiler checks in batches) and gives it one repair round on the parts with problems.

Secrets are fixed in the spine and never change. A plan costs about $0.25 to $0.45 and takes about as long as one part call (3 to 5 minutes), not the sum.

## Checking a plan with no prose when routes number in the millions

A novel with 3 choices at 19 steps has 3^19 routes. The headless run walks the **state graph** instead: a state is (chapter, clues found, flags set, costs paid up to the heavy threshold), which is all that decides what is legal and how the story ends. Reachability, dead ends, the tones reached, the number of routes to a hopeful ending (counted on the graph, not listed) and "some offer keeps hope open" are checked per state, memoised. The brief secret check uses one brief per (chapter, last action) and every plan string a brief can hold.

## Affordable writing ahead

- Offers are at most 3 after a chapter in a long story, so at most 3 chapters are written ahead.
- A brief's callbacks are the last 4 choices and the 2 earlier costs still felt, not every choice.
- Only the last two chapters are sent whole; earlier ones come through recalled facts (already so).
- Estimated writing cost of one full read: medium about $1.0, novel about $2.2 (3 chapters written per step at about $0.035, plus memory).

## Waves

| Wave | Work | Who |
|---|---|---|
| 1 | Plan schema (done by me) | me |
| 2, parallel, separate worktrees | **Engine**: state graph, memoised offers and hope, tone scaling, callbacks and part pacing in the director, synthetic medium and novel plans, headless tests. **Planner**: spine and part prompts, assembly, checks, batched spoiler check, repair. **Terms and pages**: length at begin and Ask for another, edition and world pages offer medium and novel, spend reservations by length | Sonnet each |
| 3 | Merge; real plans on a scratch database; headless over a medium and a novel plan | me |
| 4 | Prose-quality landing merged in; a medium story played to the end; 8 chapters of a novel; the 100-chapter stress run | me, spend |
| 5 | Sonnet review (2 rounds), full gates once, fast-forward | me |

## Spend plan (cap $7)

Plans on the scratch database about $1.2 (four to six plan attempts at $0.2 to $0.45), the medium story $1.2, 8 chapters of a novel $1.1, the stress run $0.65, review fixes and re-runs $1.0, spare $1.8.
