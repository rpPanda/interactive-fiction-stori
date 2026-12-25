# C5: the choices the writer is told are offered (C4-F1)

Card C5, branch `ar/c5-1` on C4 (`1ef1830b`). Synthetic material only; no model, network or paid call. Fixes the defect C4 found at `src/story/telling/context.ts:192`: `offered` came from `offeredAfter(plan, chapter)`, which applies no requirements, so the writer was told about a choice the reader cannot take (search-room needs the green-ink clue the route does not hold).

## Who sees `offered`

| Consumer | What it does with the list | Gated by craft? | Effect of the fix |
| --- | --- | --- | --- |
| `ChapterContext.offered` (`context.ts`) | Carried to the prompts below | n/a | Changed on the reader's current chapter (see decision) |
| `writerPrompt` → `offeredOf` (`prompt.ts:337`) | `<offered_choices>` block: "do not present, list or restate them" | Yes: craft chapters only (`hasCraftArc`) | Craft prompt changes when a listed choice is not open |
| scenes prompt (`prompt.ts:436`) | Same block | Yes | Same as above |
| editor (`edit.ts:239`) → `editorPrompt.render` | Whole input serialised as JSON, `offered` included | **No**: every chapter the editor reads | Editor prompt changes when a listed choice is not open |
| recorded `state.offered` (`state.ts:728-736`, `choice.make` at `state.ts:815`, `gate.ts:69`, `service.ts:758`, `milestones.ts:49`, `view.ts:129`) | The reader's real offers, and the rules for taking them | n/a | Unchanged; the fix does not write or re-derive records |
| `offeredAfter` / `legalActions` / `checkOffer` (`state.ts`) | Plan choices, and the legal subset | n/a | Unchanged |

PLAN's writer prompt has no `offered_choices` block (non-craft), so for PLAN the change reaches only the editor input.

## Decision

`offeredLabels(state, chapter)` in `context.ts`:

- The reader's current chapter (`state.chapter === chapter`) with no offer recorded: `legalActions(state)`. These are the choices the reader can take.
- A chapter whose offer is already recorded: the plan's list, as before. Historical replay stays as it was written.
- Any other chapter: the plan's list, as before. Its open choices depend on the branch taken, which `chapterContext` does not receive (see the gap below).

Using the recorded offer instead (the reader's real subset, up to four) would change the list of recorded chapters. The card forbids that, so it is left as an option for the lead.

## Measured (offline probe, not committed)

Chapter 2 of `PLAN`, after one choice (`takeAction` on the plan, `briefFor`, `chapterContext`). Characters of the labels joined by newlines; tokens are characters / 4, as in C4.

| Route | Before | After | Removed |
| --- | --- | --- | --- |
| search-room | 6 labels, 354 chars, about 89 tokens | 5 labels, 287 chars, about 72 tokens | "Take the green-inked paper to Mr. Holmes, and name Mr. Hurd to him" |
| follow-ned | 6 labels, 354 chars | 6 labels, 354 chars | none |

Editor input (JSON of the `offered` field): search-room 368 → 299 chars; follow-ned 368 → 368.

Writer prompt for a non-craft chapter such as PLAN: no `offered_choices` block, so unchanged. The craft block was not measured: building a craft brief needs more protagonist fields than the offline probe sets. Its change is exactly the removed label text.

Other plan: `syntheticPlan("medium")`, its first-legal route, 9 states with a choice. None has a plan choice that the story does not leave open, so the fix does not change that route. The new test checks that the list equals the legal labels at each state.

## Gap: chapters written ahead

`writeChapter` loads the reader's current state and passes it to `chapterContext` (`write.ts:212`, `write.ts:292`). Chapters behind a choice are written ahead while the reader is on the chapter before (`play.ts:142` plans them from `takeAction(state, branch)`). For those chapters the state passed is pre-choice, so the list stays the plan's list: the defect remains. Most chapters are written this way, so the fix reaches fewer chapters than the failing case alone suggests.

Closing it needs the state at the chapter, which is the branch. The smallest change is in `write.ts`, which C5 does not own: pass `k.number === state.chapter ? state : takeAction(state, k.branch)` (guarded like `endsStory`, since `takeAction` throws on an illegal branch). Lead decision required; it changes the writer and editor prompts of those chapters.

## Prompt behaviour and promotion

The prompt changes for the reader's current chapter where a listed choice is not open: the editor input for any chapter type, and the writer prompt for craft chapters. Promotion needs the paid comparison B5 (`@paid`); this card did not run it.

## Tests

- `tests/story-director-v2.test.ts`: `it.fails` converted to `it`, same assertion. Added: another plan's route (`medium`), and the recorded-offer case (the list stays the plan's). 47 passed (was 44 passed and 1 expected failure).

## Checks

- `tests/story-director-v2.test.ts`, `tests/story-engine.test.ts`, `tests/story-long.test.ts` (C1), and the other specs importing `telling/context.ts`: `tests/prose-quality`, `story-telling`, `story-titles`, `golden/prompts`, `story-telling-profile`, `story-scenes`, `author-controls`, `story-memory`, `story-hero-cast`, `story-telling-modes`, `story-cast-seat`, `story-telling-editor`, `telling-developmental`. 16 files, 333 passed, 0 failed, 0 skipped.
- `npx eslint src/story/telling/context.ts tests/story-director-v2.test.ts`: no issues. `git diff --check`: clean.
- `npm run typecheck`: `tsc --noEmit` printed no errors.
- Not run: the B4 comparison (no saved comparable runs, and no paid calls). B5 is required before promotion.

## Unknown

- Whether the change improves the reader's experience: unknown until F2/F3.
- Realised prose against the expected beats: not measured (no model output).
- Chapters written ahead: not fixed (see the gap).
