# C4: the writer's context for one paired choice (offline)

Card C4 of the architecture review, branch `ar/c4-1` at 788d41f1 (includes the AR-C1 integration; card base 3a1ceeb). Synthetic material only; no model, network or paid call. Traces AR-C1-S1 (`search-room` vs `follow-ned` after chapter 1 of `PLAN`, from `fixtures/stories/settlement.ts`) through the brief and the context that `write.ts` assembles.

Check: `tests/story-director-v2.test.ts`, block "C4 writer context, AR-C1-S1". Result: 44 passed, 1 expected failure (`it.fails`, C4-F1). Command (test database on port 54511): `env -u OPENAI_API_KEY -u ANTHROPIC_API_KEY -u LLM_FALLBACK_API_KEY -u CLOUD_DATABASE_URL -u PGHOST -u PGHOSTADDR -u PGSERVICE -u PGSERVICEFILE DATABASE_URL=postgres://eoo:eoo@localhost:54511/eoo npm test -- tests/story-director-v2.test.ts`.

## Method

- Chapter 2 after one choice: `takeAction` on `PLAN` with a synthetic record (six ledger facts, `f1` to `f6`): what Hester knows (`f1`, the door; `f2`, an open obligation), beliefs of three people (`f3` Roylott, `f4` Ned, `f5` Farrant), and the plan's hidden answer (`f6`).
- Context: `briefFor`, then `chapterContext` (`src/story/telling/context.ts`) with `memory` added the way `write.ts` does, then `writerPrompt`.
- Memory uses `recallCandidates`, `requiredFactIds`, `prioritizeRecall` and `inChapterOrder`, with no embedding ranking, since nothing is stored offline. Membership is exact only while the record is at most `RECALL_LIMIT` (15) facts; the spec throws beyond that. Here it holds: 6 facts.
- Counts are exact. Token estimates are `estimateTokens` (`src/builder/survey/windows.ts`, characters / 4), not a model tokenizer. A field's estimate is its own text, not a split of the prompt.
- Chapter 3 is `PLAN`'s last chapter, so its callback brief is a final brief. The hidden-knowledge check applies to chapter 2 only.

## Expected items

| Item | Status | Evidence and reason | Exact count | Estimated tokens |
| --- | --- | --- | --- | --- |
| Source pin | included | `PLAN` (fixture), chapter 2 of 3, one choice taken (`chosen` = `[{after 1, action}]`) | 1 choice | in `brief` |
| Immediate scene | included | Place and time from the chosen action and act 2; present: Hester, Mr. Edmund Lisle, and the branch's cast member | 3 on stage (search and follow) | in `brief` |
| Cast sheets | included, with one exclusion | Both branch members' sheets keep their part and description. `writerSheet` drops Roylott's stored sample line ("I am a dangerous man to fall foul of!"); by design, for older plans | 3 sheets; 678 chars (search), 604 chars (follow) | 170 (search), 151 (follow) |
| Permitted character knowledge | included, scoped | Search: Roylott's belief (`f3`) is shown. Follow: Ned's belief (`f4`) is shown. Farrant's belief (`f5`) is excluded: not on stage in chapter 2. Hester's own knowledge is not in these lines; it is in memory | 1 line per branch | 16 (search), 15 (follow) |
| Established facts (memory) | included, scoped | `f2` (open obligation, required) and `f1` (known detail). Excluded: `f3` to `f5` (beliefs, not Hester's knowledge), `f6` (not known to Hester) | 2 of 6 facts | 51 |
| Relationship changes | excluded: none recorded | The plan's effects carry no standings on either route; no "In this story" line in the brief | 0 | 0 |
| Obligation: open setup | included | `f2` is required recall, shown as "Open obligation — Kit's fees" | 1 | in memory |
| Obligation: plan cost (the due one) | included | Source `effects.cost` → chapter 2 `must` (one line, the cost beat) → chapter 2 prompt (one occurrence) → chapter 3 `should` in every legal continuation (one callback line each) | must 1; prompt 1; callback 1 per continuation (5 search, 6 follow) | in must / should |
| Obligation: reveals | included | Chapter 2 `must` carries the clue texts: search `unbolted-door`, `debt-letter`; follow `green-ink`, `unbolted-door` | 2 per branch | in must (not split) |
| Obligation: act beats and outcome | included | Chapter 2 `must`: the chosen action's outcome (first item), then two act-2 beats | 6 must items per branch (outcome, 2 reveals, cost, 2 beats) | in must (not split) |
| Hidden knowledge | excluded, verified | None of the plan's 7 hidden texts (`hiddenTexts`: the answer, its motive and means, and four clue meanings) appears in the chapter 2 context or prompt. `f6` is not in memory | 0 of 7 leaked | 0 |
| Recent prose | unknown | No stored chapter text offline; `storySoFar` is "". Production reads chapter 1 prose from `story_chapter`. Realized prose is not measured and not invented | n/a | n/a |
| Offered choices | included in context, excluded from this prompt; defect on search | `offered` lists the plan's choices, 6 on both routes. On search, one (green-ink-to-holmes) is not legal: its `green-ink` requirement is unmet. The prompt renders `offered` only for craft chapters, so for `PLAN` it is excluded | 6 listed, 5 legal (search); 6 of 6 (follow) | 89 (offered field) |

Prompt sizes (chapter 2, exact characters; estimate): search 4,790 chars, about 1,198 tokens; follow 4,672 chars, about 1,168 tokens.

## Defect C4-F1 (failing case for C5; not fixed)

- Where: `src/story/telling/context.ts:192` sets `offered` from `offeredAfter(plan, chapter)`, which applies no requirements. `legalActions` (`src/story/state.ts:418`) and `checkOffer` (`state.ts:600`) apply the requirements, so the reader can only take the legal set.
- Observed: search-room, chapter 2: `offered` has 6 labels, `legalActions` has 5. The extra is "Take the green-inked paper to Mr. Holmes, and name Mr. Hurd to him". Follow-ned: 6 and 6.
- Failing assertion (the `it.fails` test): `expect(context.offered).toEqual(legalActions(afterChoice).map(a => a.label))`. The message: "expected [ …(6) ] to deeply equal [ …(5) ]".
- Effect: small. A choice the reader cannot take is listed as "offered" to the writer. The prompt shows the list only in craft chapters.
- For C5: a candidate change is `offered` from the legal labels, or the recorded `state.offered[chapter]` where one exists. It is in the knowledge-scoping class, and C5 owns `context.ts`.

No other defect was found on this route. The missing item is realized prose, which is unknown.

## Unknown and not verified

- Realized prose against the expected beats: unknown (no model output).
- Embedding ranking in `recall`: not run; membership is exact only under 15 facts.
- Chapter 3 prompt rendering (the closing cost summary repeats the cost text in the final chapter): not measured here.
- Token estimates are character-based.
- The record is synthetic (the plan itself has no ledger facts).

## Checks

- `npm test -- tests/story-director-v2.test.ts`: 44 passed, 1 expected failure (`it.fails`, C4-F1).
- `npx eslint tests/story-director-v2.test.ts`: no issues.
- `npm run typecheck`: typegen succeeded; `tsc --noEmit` printed no errors.
- `git diff --check`: clean.
- A temporary probe (`tests/c4-probe.test.ts`) gave the counts and estimates above, and was deleted before the commit.
