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

`offeredLabels(stateAt(state, brief), chapter)` in `context.ts`:

- The reader's current chapter, no offer recorded: `legalActions(state)`.
- A chapter written ahead: `stateAt` finds the one legal choice whose brief equals the stored brief, and uses the state after that choice. Its legal actions are the list. No single match, or a candidate that throws (guarded as `endsStory` is): the plan's list, as before.
- A recorded offer keeps the list it was written under (the plan's list). Recorded `state.offered` is never written or re-derived.

Why the brief: `writeChapter` loads the reader's current state and passes it to `chapterContext` (`write.ts:212`, `write.ts:292`). For a chapter written ahead that state is before the choice. The branch is not among `chapterContext`'s arguments, and `Brief` has no branch field. `planChapter` stored `briefFor(takeAction(state, branch), intentions)` (`play.ts:142`), so the branch is the one whose brief matches.

## Limits

- Stories with a spine are planned with intentions (`play.ts:109`), which `chapterContext` cannot see (it has no database access). Where intentions change the brief (`director.ts:220`: the pace of an act), no branch matches and the chapter keeps the plan's list. Not measured.
- Two branches that give the same brief: no single match, so the plan's list.

## Measured (offline probe, not committed)

Chapter 2 of `PLAN`, after one choice, current chapter. Characters of the labels joined by newlines; tokens are characters / 4, as in C4.

| Route | Before | After | Removed |
| --- | --- | --- | --- |
| search-room | 6 labels, 354 chars, about 89 tokens | 5 labels, 287 chars, about 72 tokens | "Take the green-inked paper to Mr. Holmes, and name Mr. Hurd to him" |
| follow-ned | 6 labels, 354 chars | 6 labels, 354 chars | none |

Editor input (JSON of the `offered` field): search-room 368 → 299 chars; follow-ned 368 → 368.

A written-ahead chapter gets the same labels as the current chapter on its branch: the new test asserts `legalActions(takeAction(before, branch))` for both branches, so these numbers carry over. Written-ahead characters were not measured separately.

Writer prompt for a non-craft chapter such as PLAN: no `offered_choices` block, unchanged. The craft block was not measured; its change is exactly the removed label text.

Other plan: `syntheticPlan("medium")`, its first-legal route, 9 states with a choice. None has a plan choice that the story does not leave open, so the fix does not change that route. The test checks that the list equals the legal labels at each state.

## Prompt behaviour and promotion

The prompt changes wherever a listed choice is not open: the editor input for any chapter, and the craft writer prompt. Chapters written ahead are most chapters, so most prompts change. Promotion needs the paid comparison B5 (`@paid`); this card did not run it.

## Tests

- `tests/story-director-v2.test.ts`: `it.fails` converted to `it`, same assertion. Added: another plan's route (`medium`); the recorded-offer case (the list stays the plan's); the written-ahead case, built as `writeChapter` builds it (the pre-choice state, the stored brief read back through `Brief.parse`, `endsStory` as `false`). 48 passed (was 44 passed and 1 expected failure).

## Checks

- `tests/story-director-v2.test.ts`, `tests/story-engine.test.ts`, `tests/story-long.test.ts` (C1), and the other specs importing `telling/context.ts`: `tests/prose-quality`, `story-telling`, `story-titles`, `golden/prompts`, `story-telling-profile`, `story-scenes`, `author-controls`, `story-memory`, `story-hero-cast`, `story-telling-modes`, `story-cast-seat`, `story-telling-editor`, `telling-developmental`. 16 files, 334 passed, 0 failed, 0 skipped.
- `npx eslint src/story/telling/context.ts tests/story-director-v2.test.ts`: no issues. `git diff --check`: clean.
- `npm run typecheck`: `tsc --noEmit` printed no errors.
- Not run: the B4 comparison (no saved comparable runs, no paid calls). B5 is required before promotion.

## Unknown

- Whether the change improves the reader's experience: unknown until F2/F3.
- Realised prose against the expected beats: not measured (no model output).
- Spine stories with intentions: not measured; expected to keep the plan's list where intentions change the brief.
