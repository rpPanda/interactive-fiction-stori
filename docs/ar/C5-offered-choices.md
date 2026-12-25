# C5: the choices the writer is told are offered (C4-F1)

Card C5, branch `ar/c5-1` on C4 (`1ef1830b`). Synthetic material only; no model, network or paid call. Fixes the defect C4 found at `src/story/telling/context.ts:192`: `offered` came from `offeredAfter(plan, chapter)`, which applies no requirements, so the writer was told about a choice the reader cannot take (search-room needs the green-ink clue the route does not hold).

## Who sees `offered`

| Consumer | What it does with the list | Gated by craft? | Effect of the fix |
| --- | --- | --- | --- |
| `ChapterContext.offered` (`context.ts`) | Carried to the prompts below | n/a | Changed for the current chapter and for chapters written ahead |
| `writerPrompt` → `offeredOf` (`prompt.ts:337`) | `<offered_choices>` block: "do not present, list or restate them" | Yes: craft chapters only (`hasCraftArc`) | Craft prompt changes where a listed choice is not open |
| scenes prompt (`prompt.ts:436`) | Same block | Yes | Same as above |
| editor (`edit.ts:239`) → `editorPrompt.render` | Whole input serialised as JSON, `offered` included | **No**: every chapter the editor reads | Editor prompt changes where a listed choice is not open |
| recorded `state.offered` (`state.ts:728-736`, `choice.make` at `state.ts:815`, `gate.ts:69`, `service.ts:758`, `milestones.ts:49`, `view.ts:129`) | The reader's real offers, and the rules for taking them | n/a | Unchanged; the fix does not write or re-derive records |
| `offeredAfter` / `legalActions` / `checkOffer` (`state.ts`) | Plan choices, and the legal subset | n/a | Unchanged |

PLAN's writer prompt has no `offered_choices` block (non-craft), so for PLAN the change reaches only the editor input.

## Decision

`write.ts` passes the chapter's stored branch (`k.branch`, the one changed line: the `chapterContext` call). `chapterContext` takes the state the chapter is on, and `offeredLabels` lists its legal actions:

- The reader's current chapter: the state given. Legal actions, unless its offer is already recorded.
- A chapter written ahead (one choice on from the reader's state): the state after its stored branch (`takeAction`). Its legal actions are the list.
- A stored branch that is not a legal next step: the state given is kept, and the chapter lists the plan's choices (only hides more, as `endsStory` does).
- A recorded offer keeps the plan's list, as before. Recorded `state.offered` is never written or re-derived.
- Callers that pass no branch: a chapter written ahead keeps the plan's list.

No brief is matched. The stored brief does not decide the list, so an intention-modified brief or two branches with the same brief each get their own branch's list.

## Limits

- Only `write.ts` passes the branch. Callers that pass none keep the plan's list for chapters written ahead.
- A chapter's list depends on its stored branch being a legal next step from the reader's state; otherwise the plan's list.

## Measured (offline probe, not committed)

Chapter 2 of `PLAN`, after one choice, current chapter. Characters of the labels joined by newlines; tokens are characters / 4, as in C4.

| Route | Before | After | Removed |
| --- | --- | --- | --- |
| search-room | 6 labels, 354 chars, about 89 tokens | 5 labels, 287 chars, about 72 tokens | "Take the green-inked paper to Mr. Holmes, and name Mr. Hurd to him" |
| follow-ned | 6 labels, 354 chars | 6 labels, 354 chars | none |

Editor input (JSON of the `offered` field): search-room 368 → 299 chars; follow-ned 368 → 368.

A written-ahead chapter gets the same labels as the current chapter on its branch: the written-ahead test asserts `legalActions(takeAction(before, branch))` for both branches. Written-ahead characters were not measured separately.

Writer prompt for a non-craft chapter such as PLAN: no `offered_choices` block, unchanged. The craft block was not measured; its change is exactly the removed label text.

Other plan: `syntheticPlan("medium")`, its first-legal route, 9 states with a choice. None has a plan choice that the story does not leave open, so the fix does not change that route. The test checks that the list equals the legal labels at each state.

## Prompt behaviour and promotion

The prompt changes wherever a listed choice is not open: the editor input for any chapter, and the craft writer prompt. Chapters written ahead are most chapters, so most prompts change. Promotion needs the paid comparison B5 (`@paid`); this card did not run it.

## Tests

`tests/story-director-v2.test.ts`:

- `it.fails` converted to `it`, same assertion (the current chapter, search-room).
- Another plan's route (`medium`): the list equals the legal labels at each state.
- A recorded offer keeps the plan's list.
- A written-ahead chapter, built as `writeChapter` builds it (the pre-choice state, the stored brief read back through `Brief.parse`, `endsStory` as `false`, and the stored branch), lists the legal actions of its branch.
- An intention-modified brief: the stored brief's `pace` (the only brief field intentions reach, `director.ts` `paceOf`) differs from `briefFor`'s; the list is still the branch's.
- Two branches sharing one brief: each gets its own branch's list.
- A stored branch that is not a legal next step: the plan's list.

## Checks

- 36 spec files, all passed: the owned spec; C1 (`tests/story-engine.test.ts`, `tests/story-long.test.ts`); `tests/story-checks-write.test.ts`, `tests/prepared-first-chapter.test.ts`; the specs importing `telling/write.ts`; and the specs importing `telling/context.ts` (`prose-quality`, `story-titles`, `golden/prompts`, `author-controls`, `story-hero-cast`, `story-telling-modes`, `story-cast-seat`, `story-telling-editor`, `telling-developmental`). 554 passed, 0 failed, 0 skipped.
- `npx eslint src/story/telling/context.ts src/story/telling/write.ts tests/story-director-v2.test.ts`: no issues. `git diff --check`: clean.
- `npm run typecheck`: `tsc --noEmit` printed no errors.
- Not run: the B4 comparison (no saved comparable runs, no paid calls). B5 is required before promotion.

## Unknown

- Whether the change improves the reader's experience: unknown until F2/F3.
- Realised prose against the expected beats: not measured (no model output).
