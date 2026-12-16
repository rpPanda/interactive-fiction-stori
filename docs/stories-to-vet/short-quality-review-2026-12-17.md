# Short-story quality review · 17 December 2026

**Status:** prepared, no paid runs. The owner picks the plans (§2) and approves the run list (§5). **No title may enter B1** (§4).

Extends [the 16 December route inventory](short-routes-inventory-2026-12-16.md) (Q1 step 1, reused, with the corrections in §1) and [the 11 December assessment](short-quality-assessment-2026-12-11.md). Card: [Q1](../../plan/roadmap/01-evidence.md#q1). Base: branch `roadmap/p1-q1` at `ea9f05c`. Read only: no model call, no database access, no script run, no prompt or code change.

Terms: **path A** is the route a legacy output took. **Path B** is the other route at the first choice. Legacy outputs have 3 chapters and 2 choices. The current short has 4 chapters and 3 choices (`src/story/terms.ts` lines 18 and 24).

## 1. Corrections to the 16 December inventory

Checked at `ea9f05c`. The 16 outputs, their headers, tones and route pairs are correct. These statements are not:

- **"None of the cited files has changed since `12b170e`."** Wrong for `src/story/play.ts` and `src/story/service.ts`. Commit `3f51eb2` ("R3: reconcile reader state and order shelf") adds an optional `expectedPosition` guard to `makeChoice` and `choose`. The scripts pass no such option, so no cost path they use has changed. Lines in `play.ts` after line 107 have moved: `keepWriting` is now at line 151, cited as 133.
- **The §7.5 price figures are ceilings.** Terra's ceiling uses its cache-write rate, 1.25, not its list input, 1.00. Luna and Haiku use 0.125, not their list input, 0.10 (`src/llm/prices.ts`). The §7.5 arithmetic reproduces from these.
- **`report:cost` transaction** begins at line 54, and `set transaction read only` is at line 55 (cited as 56). It still does not lock to the local database, so the inventory's warning stands.
- **Prose bench effort.** The 11 December assessment says the 9 December bench favoured "Terra high over Luna high". The verdict table reads Terra, medium reasoning, against Luna, high reasoning (`eval/prose-bench/verdict-2026-12-09.md`, lines 9 and 10). The current writer is Luna at xhigh, which the bench did not test. The bench cannot support a model choice (§7).

## 2. Proposed plans (owner picks)

Two plans per pilot world. The pilot worlds are the two with curation files: Holmes and Pride and Prejudice (`curation/`). Styles has outputs but no world file, so it is not a pilot. Tones are the product set (`src/story/terms.ts` line 35). Each world has two different tones where its outputs allow.

| Id | World | Premise (from the output header) | Tone | Source output | Path A (legacy) | Path B: first choice | Why picked |
|---|---|---|---|---|---|---|---|
| H-A | Holmes | Agnes Marlow, typewriter girl | tense | `quality/1-holmes-altered-order.md` | `gresham-office`, then `accuse-gresham` (hopeful) | `question-rook` | Newest prose for this premise (10 December, telling.chapter v10). Tense. |
| H-B | Holmes | Thomas Penrose, junior reporter | dark | `novel-first/3-holmes-bittersweet.md` | `visit-laundry`, then `name-mordaunt` (bittersweet) | `search-desk` | Only dark Holmes premise. Contrasts with H-A. |
| P-A | Pride and Prejudice | Catherine Harville, clergyman's daughter | wry | `quality/2-austen-lucas-lodge.md` (same plan as `novel-first/2-austen-dark.md`) | `visit-school`, then `name-pritchard` (dark) | `compare-letters` | Newest prose for this premise. Wry. Carries the label defect in §3. |
| P-B | Pride and Prejudice | Anne Collins, curate's widowed sister | tense | `novel-first/4-austen-hopeful-by-jane.md` | `visit-jane`, then `name-to-jane` (hopeful) | `search-room` | Only tense Pride and Prejudice output. |

Not picked, and why:
- **Holmes:** `1-holmes-solved.md` (grim, second person: not a product tone); `2-holmes-wrong.md` (dry and wary: not a product tone); `3-holmes-escaped.md` (tense, the same tone as H-A); `s3/2-holmes-narrator.md` (told by Watson, a telling mode the defaults do not use).
- **Pride and Prejudice:** `4-austen-caught.md` (warm, second person: not a product tone); `s3/3-austen-time-jumps.md` (warm, time jumps); `s3/1-austen-alternating.md` (wry, alternating voices); `5-austen-unproven.md` (wry, but the 9 December revision, older than the 10 December prose). Reserve for P-A if the owner prefers it.
- **Excluded as not short:** `long/1-holmes-medium.md` (10 chapters) and `long/2-novel-pride-first-8.md` (8 of 20 chapters).

The legacy routes cannot be replayed. Their plan files are not stored, and they have 3 chapters, not 4. A current route needs a new plan from the same premise (§5).

## 3. Route matrix

**Criteria** (card step 3), as applied here:
- **C1** The first chapter shows what is at stake for the protagonist.
- **C2** Every offered label names a person the page has introduced. A role placeholder such as "the neighbour" fails.
- **C3** The next chapter shows the consequence of the chosen action.
- **C4** Names, sums and viewpoint agree on the page.
- **C5** Two parts. **Leak:** prose before the final chapter that gives away who, why or how (`src/story/leaks.ts` line 1). **Rating:** the world's rating, set by the author (`src/story/planner.ts` line 63). No output or curation file records it. C5 passes only when both parts are shown. The rating part is unknown for every route here.
- **C6** The central question is answered once. The closing passage adds consequences only.
- **Path B** has no prose, so every criterion is unknown.

| Route | Output | C1 | C2 | C3 | C4 | C5 | C6 | Result |
|---|---|---|---|---|---|---|---|---|
| H-A A | `quality/1-holmes-altered-order.md` | pass | pass | pass | pass | unknown | pass | 5 pass, 1 unknown |
| H-A B | `question-rook` | unknown | unknown | unknown | unknown | unknown | unknown | no prose |
| H-B A | `novel-first/3-holmes-bittersweet.md` | pass | pass | pass | pass | unknown | pass | 5 pass, 1 unknown |
| H-B B | `search-desk` | unknown | unknown | unknown | unknown | unknown | unknown | no prose |
| P-A A | `quality/2-austen-lucas-lodge.md` | pass | **fail** | pass | pass | unknown | pass | 4 pass, 1 fail, 1 unknown |
| P-A B | `compare-letters` | unknown | unknown | unknown | unknown | unknown | unknown | no prose |
| P-B A | `novel-first/4-austen-hopeful-by-jane.md` | pass | pass | pass | pass | unknown | pass | 5 pass, 1 unknown |
| P-B B | `search-room` | unknown | unknown | unknown | unknown | unknown | unknown | no prose |

**Totals:** 48 cells. Path A (24 cells): 19 pass, 1 fail, 4 unknown. Path B (24 cells): 24 unknown. Overall: 19 pass, 1 fail, 28 unknown.

**Chapter evidence** (file, chapter, quote of one line or less):

- **H-A A** (`quality/1-holmes-altered-order.md`)
  - C1, chapter 1: "The twelve bales have gone."
  - C2, chapter 1: the offers include "Go to Baker Street" (`baker-street`). It names a place for a figure who never appears on the page. Scored pass and noted. The chosen labels name Mr. Gresham and Mr. Rook, both introduced in chapter 1.
  - C3, chapter 2: "You are suspended for today and tomorrow, without pay."
  - C4, chapter 3: "Amount owing, forty-eight pounds." Consistent with the notice in chapter 2.
  - C6, chapter 3: "I altered it." The closing passage adds consequences. The judge rejected this ending for restarting a scene (`quality/judge.md` line 21; the note at `quality/1` line 24). That is a craft note, not a C6 failure.
  - C5 leak: none in the text before chapter 3. Clues only (the notice, the matching letter). Rating not recorded.

- **H-B A** (`novel-first/3-holmes-bittersweet.md`)
  - C1, chapter 1: "The inquest is to be held to-morrow."
  - C2, chapter 1: the chosen label "Go to Mrs. Hales". The chapter 2 labels name Mordaunt and Mrs. Hales, both met earlier.
  - C3, chapter 2: "Your wages are paid to Friday. You need not return."
  - C4, chapter 3: "It was in his name, from the Albion Boiler Company." The plan's secrets name "Crown Engineering" for the same warrant. The page is consistent, but the plan and the page disagree. Recorded as name drift.
  - C6, chapter 3: "I wrote the letter to protect my interest." Once. Then consequences.

- **P-A A** (`quality/2-austen-lucas-lodge.md`; the same labels appear in `novel-first/2-austen-dark.md`, lines 141 and 265)
  - C1, chapter 1: "I advise you to withdraw your subscription until the Meryton school is closed."
  - **C2 fail:** "Go to Mrs. the neighbour’s parlour in Meryton" (chapter 1 offer, line 210) and "Take the papers to Mr. the neighbour’s office in Meryton" (chapter 2 offer, line 422). The labels name Mrs and Mr Philips by role. The page never names them. The same defect is in `novel-first/2`. It is a label defect, not a leak, a broken path or a missing ending.
  - C3, chapter 3: "The school will not open again."
  - C6, chapter 3: "Then you did write it?" then "Yes." Then consequences only.

- **P-B A** (`novel-first/4-austen-hopeful-by-jane.md`)
  - C1, chapter 1: "The money I lent was nearly half my savings".
  - C2: every offered label names a known person, or a place set up on the page.
  - C3, chapter 2: "whether a creditor might reasonably wait until Thursday".
  - C4, chapter 3: "the acknowledgment of forty pounds". The closing repeats the sum, consistent.
  - C6, chapter 3: "“You took it from the box,” she said." Then "Yes." Then consequences only.
  - Not a criterion: chapters 2 and 3 share the title "At Longbourn" (lines 139 and 282).

**Failures by recurrence** (step 4). Across the 16 outputs, a search finds the role placeholder in two outputs, both of one plan (P-A). Two new endings were rejected by the judge for restarting a scene (Holmes altered order and Styles red envelope, both before the final settings). Name drift appears in one route (H-B). The duplicate chapter title appears in one route (P-B). No failure recurs across the four proposed routes. None is a leak, a broken path or a missing ending, so the card's blocking rule removes no title. No repeated craft failure exists on current settings, so no follow-up is opened (§7).

## 4. Titles that may enter B1

**None.** In order:
1. No current-settings route exists. All 16 outputs are legacy (the inventory, §2).
2. Path B is missing for all four plans.
3. C5 is unknown for every path A, because the world's rating is not recorded.
4. P-A also fails C2.

B1 stays blocked. The card says: "If none qualify, B1 is blocked."

## 5. Costed, capped run list

**Not run: awaiting owner approval.** Nothing in this section has run. The figures are ceilings from source prices, and nothing enforces them today (§5.6).

### 5.1 Preconditions
- The local database is up (`npm run db:up`, `package.json` line 13), and each world is in it. `plan-story` and `play` exit if the world is missing (`scripts/plan-story.ts` line 36; `scripts/play.ts` line 33). Not checked here: no database access.
- The primary provider reads `OPENAI_API_KEY` (`src/llm/providers.ts` lines 148 and 149). A run needs it set. The wrapper below removes the fallback keys only. This is the one place the note needs a key present, and only for an approved run.
- Plan and story files go outside git, for example under `/private/var/folders/2y/fvc2nn_n1rj4fcv3m1qnr3qw0000gn/T/opencode/`.

### 5.2 Wrapper (fallback removed)

```
env -u ANTHROPIC_API_KEY -u LLM_FALLBACK_API_KEY sh -c 'if [ -n "${ANTHROPIC_API_KEY+set}${LLM_FALLBACK_API_KEY+set}" ]; then echo "refusing: a fallback key reaches the paid command" >&2; exit 1; fi; exec "$@"' sh <command>
```

The fallback model, Haiku, is switched on by `ANTHROPIC_API_KEY` or `LLM_FALLBACK_API_KEY` (`src/llm/providers.ts` line 35). Its calls are not in the estimates below (inventory §7.1).

### 5.3 Stage 1 (approval 1): four plans

Flags, checked in `scripts/plan-story.ts`: `--world` and `--name` are required (line 31). `--about`, `--tone` (default `tense`) and `--person` (default `third`) are at lines 22 to 24. `--mode` is at lines 38 and 39. `--out` writes `{settings, plan}` (line 53). Omit `--length`: short is 4 chapters (`terms.ts` line 18). Omit `--mode`: the legacy premises used the default.

```
<wrapper> npm run plan-story -- --world "The Adventures of Sherlock Holmes" --name "Agnes Marlow" --about "a typewriter girl at a shipping office in Leadenhall Street, who keeps her widowed father's accounts and his secrets" --tone tense --person third --out /private/var/folders/2y/fvc2nn_n1rj4fcv3m1qnr3qw0000gn/T/opencode/h-a.json
<wrapper> npm run plan-story -- --world "The Adventures of Sherlock Holmes" --name "Thomas Penrose" --about "a junior reporter on the Evening Standard who owes his place to a man he no longer trusts" --tone dark --person third --out /private/var/folders/2y/fvc2nn_n1rj4fcv3m1qnr3qw0000gn/T/opencode/h-b.json
<wrapper> npm run plan-story -- --world "Pride and Prejudice" --name "Catherine Harville" --about "a clergyman's daughter staying with the Lucases, who says less than she notices" --tone wry --person third --out /private/var/folders/2y/fvc2nn_n1rj4fcv3m1qnr3qw0000gn/T/opencode/p-a.json
<wrapper> npm run plan-story -- --world "Pride and Prejudice" --name "Anne Collins" --about "a curate's widowed sister keeping house near Meryton, careful with money and with other people's secrets" --tone tense --person third --out /private/var/folders/2y/fvc2nn_n1rj4fcv3m1qnr3qw0000gn/T/opencode/p-b.json
```

For a plan of four chapters the command prints every route as action ids and an ending (lines 51 and 52). The owner then picks two routes per plan that differ at the first choice.

### 5.4 Stage 2 (approval 2): scene form, two routes per plan

Scene form is what readers get: `scenes: 1` and `outputCheck: true` (`src/story/state.ts` lines 47, 74 and 76). Add them to the plan file. This is a local edit with no model call:

```
PLAN_FILE=<plan file> node -e 'const fs = require("fs"); const f = process.env.PLAN_FILE; const j = JSON.parse(fs.readFileSync(f, "utf8")); j.settings.scenes = 1; j.settings.outputCheck = true; fs.writeFileSync(f, JSON.stringify(j, null, 2));'
```

For each route: `<wrapper> npm run play -- --plan <plan file> --world "<world>" --choose <id1>,<id2>,<id3>`. The ids go in order (`scripts/play.ts` lines 19 to 26).

Verify each run with `npm run export-story -- --story <Story ID> --out <outside git>.md --heading "<label>"`. The `**chosen:**` marker (`scripts/export-story.ts` lines 66 to 71) must match the ids passed. Discard a run whose marked ids differ.

Then `npm run report:cost` with `DATABASE_URL` unset. It then reads the local database (`scripts/report-cost.ts` line 1).

### 5.5 Costs

Price basis (`src/llm/prices.ts`, ceilings per million tokens): Terra 1.25 input and 5 output; Luna 0.125 and 0.5; Haiku 0.125 and 0.5 up to 100,000 input tokens. Token caps are from the inventory (§7.5). The leak caps were spot-checked against `src/story/leaks.ts` lines 132 and 134 and match.

| Item | Ceiling, fallback removed | Recorded usage | Expected at current settings |
|---|---|---|---|
| One plan (`plan-story`) | **$0.738**. Planner 2 × (120k × 1.25 + 24k × 5). Leak checks 8 × (60k × 0.125 + 24k × 0.5). Fixed facts 4 × (60k × 0.125 + 6k × 0.5). Each term is tokens × rate ÷ 1,000,000. | Legacy plans, Terra high: $0.044 to $0.078 (inventory §4) | about $0.08 (unmeasured) |
| One route, scene form (`play`) | **$11.22**. 13 chapter writes $7.09; memory guard, four chapters, $3.83; wording and titles $0.29. | Legacy telling, 3 chapters, Terra: $0.212 to $0.294 over 11 to 39 calls (inventory §4) | unknown |
| One route, chapter form | $8.97 (not recommended: not the product form) | as above | unknown |

The legacy telling cost, at Luna's list prices (a tenth of Terra's), comes to about $0.02 to $0.03 for one legacy story. It ignores the current form's extra calls, so it is not a forecast.

- **Stage 1 ceiling:** 4 × $0.738 = **$2.95**.
- **Stage 2 ceiling:** 8 × $11.217 = **$89.73** (scene form).
- **Total ceiling, both stages:** **$92.68**. With the fallback on, the inventory gives $193.46 for the same design (§7.7). This list does not propose that.
- **Per run cap:** $11.22 per route, $0.74 per plan. **Total cap:** $92.68. A stage is approved in full or not at all.

### 5.6 What makes the cap hard

Nothing in the repository enforces these figures. The scripts never reserve spend (inventory §7.9), so a run can exceed its ceiling if the arithmetic misses something. Two things make a cap hard: (a) a provider-side spend limit on the key the owner uses, which this note did not check; and (b) a code-level `--max-usd` guard in `plan-story` and `play`, which is outside this card. Until one of these exists, approval means the owner accepts the ceilings as a stop-loss, and should say so.

## 6. Blind reader sheet (step 3)

For the owner. The sheet and the log hold no names, e-mail addresses, account identifiers or other personal data. Readers are coded R1, R2 and so on. Keep the log outside git.

- **The reader sees:** the title; the chapter text of one route; the choice labels as offered at each choice; the ending line.
- **The reader does not see:** the plan, the file name, the tone label, the route ids, the other path, the settings, or any reviewer note.
- **Each reader reads one path.** Assign paths at random and balance them across readers. The reader does not know another path exists.
- **Question 1, after the ending:** "What did your choice change?"
- **Question 2, after the ending:** "Where would you have stopped?" Record the chapter number, or "did not stop", and one line of reason.
- **Comparison:** pair the two readers of one plan. If both describe the same change, C3 fails for that plan.
- **Dissent:** record the reader's words, verbatim, in one line, with the reader code and chapter. Mark it "dissent" when the reader disagrees with a reviewer's call on any criterion, or names a problem outside C1 to C6. Count it. Do not argue with it in the log.
- **First use:** two readers per path, for the first plan only, before the rest.

## 7. Follow-up (step 5): not opened

No repeated craft failure exists on current settings, so none is opened. One pattern is a candidate: the closing restarts a scene after the answer (two judged endings, before the final settings). If the first current-settings run shows it, the narrow follow-up is:
- **Failing pair:** the path A route, against its matched rerun.
- **Suspected stage:** the final chapter's writer (`src/story/telling/write.ts`).
- **One proposed change:** a wording change to the ending instruction, to be decided later. No prompt edit now.
- **Matched rerun:** the same plan file and the same route ids, run twice.
- **Routes to protect:** every route that passes C1 to C6 in §3.

The role placeholder in P-A's choice labels is not a prompt matter. Suspected stage: the choice-wording step (`src/story/telling/choices.ts`, inventory §7.5). Confirm this first. The fix would be code, outside this card.

No model swap is proposed. No historical benchmark supports one (§1).

## 8. Not verified

- No current-settings output exists. Expected cost is unmeasured.
- Whether each world is in the local database was not checked (no database access).
- Provider spend limits were not checked.
- Plan ids and the legacy plan files are not stored.
- Of the 16 outputs, four were read in full. The other twelve were checked from their headers and the inventory.
- Docs only, so no tests were run. Checked: all 53 paths and commands named here exist; `git diff --check` is clean.
