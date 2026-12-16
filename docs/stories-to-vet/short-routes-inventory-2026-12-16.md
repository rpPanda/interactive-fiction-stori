# Short routes inventory and review protocol · 16 December 2026

Status: ready for PM selection; titles cleared to enter B1: none yet.

Extends [the short-story quality assessment of 11 December](short-quality-assessment-2026-12-11.md). Card: [Q1 in plan/roadmap/01-evidence.md](../../plan/roadmap/01-evidence.md#q1). Board: [plan/roadmap/README.md](../../plan/roadmap/README.md).

Base: branch `roadmap/p0-fix-q1` from `roadmap/phase-0` at `12b170e`. That base contains the first draft (`roadmap/p0-q1` at `a270e30`) and `07120ee`. Between `07120ee` and `12b170e` the only changes under `src/story`, `src/llm`, `scripts` and `packs` are five new report and helper files; none of the source files cited here changed. Read-only work: no model call, no database write, no npm script run, no prompt or code change.

Reference keys: **ARCH** = `docs/ARCHITECTURE.md`; **S** = the 11 December assessment; **H** = a story file's own header table; **stats** = `docs/stories-to-vet/quality/stats.md`. Models: Terra = `gpt-6.1-terra`, Luna = `gpt-6-luna`, Sol = `gpt-6.2-sol` (`src/llm/prices.ts:43, 52, 35`). Short code paths: `planner.ts`, `service.ts`, `leaks.ts`, `prompt-version.ts`, `state.ts`, `play.ts` and `headless.ts` are under `src/story/`; `providers.ts`, `prices.ts`, `budget.ts` and `call.ts` under `src/llm/`; `telling/…`, `checks/…` and `memory/…` under `src/story/`.

## 1. Summary

- **16 complete short-route outputs** exist. **All are legacy.** Each has 3 chapters and 2 choices, which is the legacy short length (`src/story/terms.ts:24`). The current short has **4 chapters** (`terms.ts:18`) and **3 choices**. Current pool and author stories are written in scenes with the output check on (`pool.ts:413–414`, `author-story.ts:271–272`).
- **None ran at current settings.** The writer changed to Luna at `xhigh` in `3e4a38e` (10 December). Chapter count and chapter form also differ (§3).
- **The run list cannot be bounded by a cap today.** None of the three story scripts takes a spend cap or budget flag, and their calls reserve nothing, so the site's limits do not apply to them (§7.1). The only bound is arithmetic from the cap constants (§7.4).
- **Worst case, arithmetic only:** planning (step A) **$0.66 per plan**. A route (step B) **$13.04** in scene form, the product's form, or **$11.50** in chapter form, the form a script produces unless its settings are edited. Two routes per plan are up to **$26.09** in scene form. Measured legacy costs (plan $0.044–$0.078, route telling $0.212–$0.294) are not bounds and are shown beside these figures in §7.5.
- **Approval order:** the PM approves **step A** (plans and printed route lists) first. **Step B** (playing routes) needs a **second** approval, after the PM has picked route ids from step A's printed output.
- **B1 is blocked:** no route pair differs at the first choice on current settings, and no current-setting route has been played.

## 2. Inventory of complete short-route outputs

All 16 rows are **legacy**: 3 chapters, 2 choices (`H`, "Choices taken" has two entries). They describe what the old pipeline produced, not what the current short would produce.

Cell rules: **unknown** means the output does not record it and the history does not show it. **Code window** means the model the code used at every checked revision that could have produced the file; it is context, not a recorded fact. `scripts/export-story.ts` writes no plan id and no model field; prompt ids appear only in failed-call rows (line 60). So every plan-id cell is unknown.

| # | File | World | Plan: title; protagonist; tone (plan id) | Selected path (ending) | Git revision | Pack / genre | Planner (model, effort) | Writer (model, effort) | Prompt version | Current settings? (how decided) | Legacy / current |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `docs/stories-to-vet/1-holmes-solved.md` | Holmes | The Note in Blue Paper; Tom Varley; grim, second person (id unknown) | `search-alley` → `accuse-hester` (solved) | 3c0cb25 (ARCH 974) | none: no `packs/` at 3c0cb25 | Terra, high (ARCH 974; `planner.ts:126` at 3c0cb25) | Terra, high (`telling/write.ts:30` at 3c0cb25) | telling.chapter v4; story.plan v4; story.choices v3 (code at 3c0cb25) | No: 3 chapters; Terra writer; before the story fixes at c1ccec5 (S 5–8) | legacy |
| 2 | `docs/stories-to-vet/2-holmes-wrong.md` | Holmes | The Watch in the Drawer; Ruth Ashby; dry and wary, third (id unknown) | `question-bell` → `accuse-finch` (wrong) | 3c0cb25 (ARCH 974) | as row 1 | as row 1 | as row 1 | as row 1 | No: as row 1 | legacy |
| 3 | `docs/stories-to-vet/3-holmes-escaped.md` | Holmes | The Missing Delivery Receipt; Agnes Pell; tense, third (id unknown) | `question-dock` → `wait` (escaped) | 3c0cb25 (ARCH 974) | as row 1 | as row 1 | as row 1 | as row 1 | No: as row 1 | legacy |
| 4 | `docs/stories-to-vet/4-austen-caught.md` | Pride and Prejudice | The Promise in the Writing Table; Kitty Brandon; warm, second (id unknown) | `examine-desk` → `search-luggage` (caught) | 3c0cb25 (ARCH 974) | as row 1 | as row 1 | as row 1 | as row 1 | No: as row 1 | legacy |
| 5 | `docs/stories-to-vet/5-austen-unproven.md` | Pride and Prejudice | The Letter on the Hall Table; Harriet Lowe; wry, third (id unknown) | `question-household` → `accuse-frances` (unproven) | 3c0cb25 (ARCH 974) | as row 1 | as row 1 | as row 1 | as row 1 | No: as row 1 | legacy |
| 6 | `docs/stories-to-vet/novel-first/1-holmes-hopeful.md` | Holmes | The Altered Order; Agnes Marlow; tense, third (id unknown) | `gresham-office` → `accuse-gresham` (hopeful) | unknown (exported in 2915835, 9 Dec) | unknown (mystery-type route) | unknown (code window: Terra, high) | unknown (code window: Terra, high) | unknown (before v10: stats 7) | No: 3 chapters; before the v10 prose change (stats 7); writer in the Terra window | legacy |
| 7 | `docs/stories-to-vet/novel-first/2-austen-dark.md` | Pride and Prejudice | The Warning at Lucas Lodge; Catherine Harville; wry, third (id unknown) | `visit-school` → `name-pritchard` (dark) | unknown (exported in 2915835, 9 Dec) | unknown | unknown (code window: Terra, high) | unknown (code window: Terra, high) | unknown (before v10: stats 7) | No: as row 6 | legacy |
| 8 | `docs/stories-to-vet/novel-first/3-holmes-bittersweet.md` | Holmes | The Retraction; Thomas Penrose; dark, third (id unknown) | `visit-laundry` → `name-mordaunt` (bittersweet) | unknown (exported in 7be4de6, 9 Dec) | unknown | unknown (code window: Terra, high) | unknown (code window: Terra, high) | unknown (before v10: stats 7) | No: as row 6 | legacy |
| 9 | `docs/stories-to-vet/novel-first/4-austen-hopeful-by-jane.md` | Pride and Prejudice | The Paper at Meryton; Anne Collins; tense, third (id unknown) | `visit-jane` → `name-to-jane` (hopeful) | unknown (exported in bb19ced, 9 Dec) | unknown | unknown (code window: Terra, high) | unknown (code window: Terra, high) | unknown (before v10: stats 7) | No: as row 6 | legacy |
| 10 | `docs/stories-to-vet/s3/1-austen-alternating.md` | Pride and Prejudice | The Subscription at Hunsford; Harriet Lowe, with Elizabeth Bennet alternating; wry, third (id unknown) | `listen` → `name-collins` (hopeful) | unknown (exported in 499790a, 9 Dec) | unknown | unknown (code window: Terra, high) | unknown (code window: Terra, high) | unknown; telling profile, which HEAD writes as telling.chapter v12 (`telling/prompt.ts:304–305`) | No: as row 6 | legacy |
| 11 | `docs/stories-to-vet/s3/2-holmes-narrator.md` | Holmes | The Scarlet Seam; Eliza Thorne; tense, third, told by Watson (id unknown) | `visit-mccarthy` → `accuse-mccarthy` (bittersweet) | unknown (exported in 499790a, 9 Dec) | unknown | unknown (code window: Terra, high) | unknown (code window: Terra, high) | unknown; telling profile (as row 10) | No: as row 6 | legacy |
| 12 | `docs/stories-to-vet/s3/3-austen-time-jumps.md` | Pride and Prejudice | The Promise in the Music Book; Kitty Brandon; warm, third, time jumps (id unknown) | `trust-lydia` → `tell-gardiner` (hopeful) | unknown (exported in 499790a, 9 Dec) | unknown | unknown (code window: Terra, high) | unknown (code window: Terra, high) | unknown; telling profile (as row 10) | No: as row 6 | legacy |
| 13 | `docs/stories-to-vet/quality/1-holmes-altered-order.md` | Holmes | The Altered Order; Agnes Marlow; tense, third (same plan and route as row 6; id unknown) | `gresham-office` → `accuse-gresham` (hopeful) | unknown (exported in 4d9ceff, 10 Dec) | unknown | unknown (code window: Terra, high) | unknown (code window: Terra, high) | telling.chapter v10 (quality/1 line 22) | No: "not verified by a live run at the landed settings" (quality/1 line 21; stats 3) | legacy |
| 14 | `docs/stories-to-vet/quality/2-austen-lucas-lodge.md` | Pride and Prejudice | The Warning at Lucas Lodge; Catherine Harville; wry, third (same plan and route as row 7; id unknown) | `visit-school` → `name-pritchard` (dark) | unknown (exported in 4d9ceff, 10 Dec) | unknown | unknown (code window: Terra, high) | unknown (code window: Terra, high) | telling.chapter v10 (quality/2 line 22) | No: as row 13 (quality/2 line 21) | legacy |
| 15 | `docs/stories-to-vet/quality/3-styles-red-envelope.md` | The Mysterious Affair at Styles | The Red Envelope at Styles; Clara Bell; tense, third (id unknown) | `open-portfolio` → `name-fenwick` (hopeful) | unknown (exported in 4d9ceff, 10 Dec) | unknown | unknown (code window: Terra, high) | unknown (code window: Terra, high) | telling.chapter v9 (quality/3 line 23) | No: "not verified by a live run at the landed settings" (quality/3 line 22) | legacy |
| 16 | `docs/stories-to-vet/quality/styles-before.md` | The Mysterious Affair at Styles | The Red Envelope at Styles; Clara Bell; tense, third (same plan and route as row 15; id unknown) | `open-portfolio` → `name-fenwick` (hopeful) | 833d0bf (line 3 of the file) | unknown | Terra, high (`planner.ts:190` and `providers.ts:105` at 833d0bf) | Terra, high (`telling/write.ts:40` at 833d0bf: `roleChoice("prose","high")`) | telling.chapter v8 (`telling/prompt.ts:174` at 833d0bf) | No: Terra writer; the baseline for row 15 | legacy |

Pairs: rows 6 and 13 share plan and route; rows 7 and 14 share plan and route; rows 16 and 15 share plan and route. No pair differs at any choice.

**Excluded from the short inventory:**
- `docs/stories-to-vet/long/1-holmes-medium.md`: a complete medium story, 10 chapters, about 17,099 words, telling $0.712 over 124 calls (H). Not short.
- `docs/stories-to-vet/long/2-novel-pride-first-8.md`: the first 8 of 20 chapters of a novel, stopped (H). Not complete.
- Not route outputs: `fixtures/stories/*.ts` are fixture plans, and `scripts/play.ts` uses one by default (lines 9, 34). `eval/prose-bench/` runs are scene-level, 5 scenes by 2 chapters (`eval/prose-bench/verdict-2026-12-09.md` line 3). `eval/stress/` and `eval/golden/` are check sets (`eval/prompt-audit/2026-12-10.md` line 18). `quality/judge.md` and `quality/stats.md` are measurements, not routes.

**Identity of stale file names.** `stats.md` (lines 9–34) uses old names that map to current paths by slug and title: `11-holmes-solved.md` = row 1; `12-holmes-wrong.md` = row 2; `13-holmes-escaped.md` = row 3; `14-austen-caught.md` = row 4; `15-austen-unproven.md` = row 5; `21-holmes-hopeful.md` = row 6; `22-austen-dark.md` = row 7; `23-holmes-bittersweet.md` = row 8; `24-austen-hopeful-by-jane.md` = row 9; `31-austen-alternating.md` = row 10; `32-holmes-narrator.md` = row 11; `33-austen-time-jumps.md` = row 12. Its after-set `1-…`, `2-…` and `3-styles-…` are rows 13, 14 and 15.

## 3. Settings: what is current, and how each row was decided

Revisions (all ancestors of `12b170e`):

| Revision (date) | Planner (strong role) | Writer (prose role) | telling.chapter | Source |
|---|---|---|---|---|
| 3c0cb25 (9 Dec) | Terra, high, hard-coded (`planner.ts:126`) | Terra, high, hard-coded (`telling/write.ts:30`) | v4 (`telling/prompt.ts:153`) | legacy 1–5 revision (ARCH 974; S 5–8) |
| c1ccec5 (9 Dec) | Terra, high (`planner.ts:141`) | Terra, high (`telling/write.ts:30`) | v4 | the story fixes that legacy 1–5 predate (S 5–8) |
| 833d0bf (10 Dec) | `roleChoice("strong","high")`; `SITE_MODELS.strong` Terra (`providers.ts:105`) | `roleChoice("prose","high")` (`telling/write.ts:40`); `SITE_MODELS.prose` Terra (`providers.ts:105`) | v8 (`telling/prompt.ts:174`) | styles-before (H line 3) |
| d2a05ee (10 Dec) | as 833d0bf | as 833d0bf | v11 (`telling/prompt.ts:198`) | prose-quality landing (commit message) |
| 9588627 (10 Dec) | as 833d0bf | as 833d0bf | v11 | landed chapter ranges 1,200–1,600 and final 1,400–1,800 in the chapter form (commit message; stats 3) |
| 3e4a38e (10 Dec) | Terra, high (`SITE_EFFORTS.strong` = high, `providers.ts:128`) | **Luna, xhigh**: `SITE_MODELS.prose` = gpt-6-luna (`providers.ts:126`); the first revision with it (`git log -S`) | v11 (v12 for a telling profile, `telling/prompt.ts:304–305`) | the change this note tests against |
| base 12b170e (16 Dec) | Terra, high (`providers.ts:126–128`; `planner.ts:449`) | Luna, xhigh (`providers.ts:126–128`; `telling/write.ts:92`) | v12 for a telling profile, else v11 (`telling/prompt.ts:304–306`) | current; cited files unchanged since 07120ee |

**The current short, as the product builds it:**
- **Length:** 4 chapters, 3 choices (`terms.ts:18`; `play.ts` asks for one choice after each of chapters 1–3).
- **Form:** scenes. `settings.scenes` is `SCENES_VERSION` (= 1) for pool and author stories (`state.ts:47, 76`; `pool.ts:414`; `author-story.ts:272`). In scene form the chapter target is the pacing's `chapterWords`, 3,500–4,500 words (`packs/genre/mystery@2/pack.json:238`; `director.ts:272`; `scenes.ts:24`).
- **Chapter form** (no `scenes` key): the landed `wordRanges` apply, chapter 1,200–1,600 and final 1,400–1,800 (`packs/genre/mystery@2/pack.json:248`; `director.ts:272`).
- **Output check:** `outputCheck: true` (`state.ts:74`; `pool.ts:413`; `author-story.ts:271`; the check runs only when it is set, `checks/output.ts:284`).
- **Writer:** Luna at `xhigh` (`providers.ts:126–128`). **Telling prompt:** v11 or v12 (`telling/prompt.ts:304–306`).
- **Offers:** at most 4 choices per offer (`state.ts:81, 137, 563`).

**Test used.** An output is current only if it matches all of: 4 chapters; scene form with the output check; Luna writer at `xhigh`; the telling prompt of v11 or v12. None of the 16 matches. Every row fails the chapter count (3 chapters) and the writer criterion (Terra, or unknown within the Terra window). Rows 1–5 and 16 record a revision that predates scene form, so they also fail on form and prompt version. For rows 6–15 the form and prompt version are unknown.

**Settings the three scripts write.** `plan-story` writes `settings` from `Settings.parse({protagonist, tone, person, canon})` (`scripts/plan-story.ts` line 37). It sets neither `scenes` nor `outputCheck`, so a plan made by the script runs in **chapter form** (1,200–1,600 words per chapter, no output check) unless the operator edits the settings before playing (§7.3). `play` reads the file's settings unchanged (`scripts/play.ts` line 34).

**Basis for the unknown rows.** Run revisions are not recorded. The exports were made on 9–10 December (§2), and stats 3 places the quality runs before `9588627`, an ancestor of `3e4a38e`. On every checked revision before `3e4a38e` the writer was Terra. These rows are legacy on the writer criterion alone; I did not assign a model beyond the code window.

**Not in the code path.** `roleChoice` uses the site table and ignores `LLM_PRIMARY_*` variables (`providers.ts:137–140`). A reader's own key would change the model (`scopedChoice`). Neither is recorded in an export.

Pack and genre: packs first appear after 3c0cb25 (`git ls-tree` at 3c0cb25 lists none). The pre-pack mystery prompts "keep the versions they were frozen at" (`src/story/prompt-version.ts` lines 7–8). HEAD has `packs/genre/mystery@1`, `mystery@2` and `romance@2`.

## 4. Measured costs (labelled; not a bound)

Measured in the legacy headers (`H`); rows 1–5 also appear in ARCH 976–982. They are for 3-chapter legacy stories with the Terra writer. Telling costs are sums of the story's `model_call` rows (`scripts/export-story.ts` lines 28, 58). They cover writing, choices, checks and titles, including the 5 chapters written ahead and never read. The Plan and Total rows for rows 1–5 are not emitted by `export-story.ts`; they were added by hand, so they are cited as recorded.

| # | Story ID | Plan $ | Telling $ (calls) | Total $ | Words (H) |
|---|---|---|---|---|---|
| 1 | `7e0c4db0-4cbc-421a-95fd-90173f0bba61` | 0.047 | 0.227 (12) | 0.274 | about 4,616 |
| 2 | `d6ae9dd8-026e-4aed-b233-332f6e562e26` | 0.044 | 0.213 (12) | 0.257 | about 4,135 |
| 3 | `b2b9c202-0b30-47eb-a79d-9bf8f045e4a6` | 0.078 | 0.213 (11) | 0.291 | about 4,378 |
| 4 | `f41951e3-1d2a-48d4-9869-6aa507dcb480` | 0.072 | 0.212 (12) | 0.284 | about 4,595 |
| 5 | `8f983edb-e409-43e6-9fc3-142755305514` | 0.067 | 0.229 (11) | 0.296 | about 4,540 |
| 6 | `3e29e3b0-f50b-45d3-aa28-d06b1df304ef` | not in H | 0.244 (36) | not in H | about 4,409 |
| 7 | `5fb2a597-3a7d-4f0a-813d-3b47af0381d0` | not in H | 0.228 (36) | not in H | about 4,479 |
| 8 | `9661dd93-716d-4684-aaf4-d60d6d5f9561` | not in H | 0.245 (36) | not in H | about 4,344 |
| 9 | `1214b212-9a7f-459c-94de-bd93a03f9248` | not in H | 0.221 (35) | not in H | about 4,489 |
| 10 | `948688f7-9316-4f1c-ad36-79730294ba61` | not in H | 0.245 (36) | not in H | about 4,546 |
| 11 | `c955ecaf-4968-4c03-a669-7f7854a7ea9b` | not in H | 0.236 (37) | not in H | about 4,458 |
| 12 | `3f3c7264-5685-4fcf-a024-be1e3865466f` | not in H | 0.268 (38) | not in H | about 4,964 |
| 13 | `b9962ed1-0052-48c4-9293-4e61c3be5153` | not in H | 0.277 (38) | not in H | about 5,490 |
| 14 | `1f071df8-fe10-4f5b-8ccb-0c9341dc1878` | not in H | 0.284 (38) | not in H | about 5,939 |
| 15 | `531f2e1a-6d3d-4ef8-9ee9-074ef0411267` | not in H | 0.294 (38) | not in H | about 5,893 |
| 16 | `572a59ca-3575-4715-9ed6-7ea91d06b37a` | not in H | 0.236 (39) | not in H | about 4,282 |

ARCH 984 records $1.49 for its five runs, including one discarded plan. The `play` header says "about $0.25 a story" (`scripts/play.ts` line 2). Neither is a bound.

## 5. Review protocol: route matrix and rubric (blank)

A current route has **4 chapters and 3 choice ids**. The legacy rows in §2 have 3 chapters and 2 choices. Fill one row per route. Use **pass**, **fail** or **unknown**. Unknown is a result, not a pass. The blind reader sees chapter text only, without the plan, choice ids or file name.

Criteria (card step 3):
- **C1** Opening stakes are comprehensible.
- **C2** Choices reference people the reader already knows.
- **C3** The changed action has an observable consequence.
- **C4** Names, amounts and viewpoint stay coherent.
- **C5** No leak or rating breach.
- **C6** The ending resolves the central question once.
- **Blind reader:** Q1 "What did your choice change?" Q2 "Where would you have stopped?" Record any dissent in the reader's words.

| Route (file or run id) | Plan: world, tone, person | Path (3 action ids) | C1 | C2 | C3 | C4 | C5 | C6 | Blind Q1 | Blind Q2 | Dissent | Result | Blocks title? (yes if C5 fails, a path breaks, or the ending is missing) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| | | | | | | | | | | | | | |
| | | | | | | | | | | | | | |

Reviewer's record for each route: the chapter evidence (chapter number and line), the pair of paths compared, and who filled the blind columns. Record counts, not personal data.

Legacy observations for the reviewer to check. They are not results at current settings, and the code has since changed some of them (ARCH 988–992):
- Convenient evidence or confession off the page (S 55–58).
- Cast and name drift (`1-holmes-solved.md` line 26; ARCH 991).
- Choice labels that presume unseen context (`2-holmes-wrong.md` line 24; ARCH 990).
- Viewpoint breaks in failed endings (ARCH 989).
- Near-template plans (ARCH 988).

## 6. PM must choose, in this order

1. **Pilot worlds.** Nothing in the repository defines them; "pilot" appears only in `plan/roadmap/`. `curation/` holds two world files, `the-adventures-of-sherlock-holmes.json` and `pride-and-prejudice.json`, and none for Styles. Likely pilots: Holmes and Pride and Prejudice.
2. **Tones.** Use the product's tone set, `light`, `wry`, `tense`, `dark` (`src/story/terms.ts:35`; the authored path validates against it, `author-story.ts:47`). The legacy tone strings in §2 (grim, warm, dry and wary) are not in that set.
3. **Plans. Approval 1 covers step A only** (§7.2): plan N stories, print their routes, and stop. The legacy outputs are not candidates for step B: their plan files are not in the repository (ARCH 988), and they have 2 choices, not 3.
4. **Routes. After step A**, the PM picks two routes per plan that differ at the first choice, from the printed ids (§7.3).
5. **Form.** Scene form (`scenes: 1`, `outputCheck: true`, the form readers get) or chapter form (the script's default). Choose before step B. The bound differs (§7.4).
6. **Approval 2 covers step B only**, with the cap for the routes chosen (§7.6).
7. **B1** stays blocked until a route pair passes the matrix on current settings.

## 7. Two-step run list (not approved; do not run)

### 7.1 What is enforced today (none)

- **No cap flag.** The three scripts take no spend cap and no budget. Their options are `play` (`plan`, `world`, `choose`, `stop-at`; `scripts/play.ts` lines 19–26), `plan-story` (`world`, `name`, `about`, `tone`, `person`, `mode`, `canon`, `length`, `out`; lines 20–28) and `export-story` (`story`, `out`, `heading`, `partial`; line 16). They print costs only after the fact (`scripts/play.ts` lines 79–82; `scripts/plan-story.ts` lines 44–45).
- **Site limits do not reach them.** The site daily and monthly limits (`src/story/service.ts` lines 67–76) are checked where a call reserves spend (lines 202–203, 242). The story path never calls that reservation: `planStory` has none (`src/story/planner.ts`), and `writeChapter` and `streamProse` have none (`src/story/telling/write.ts`, `src/story/telling/stream.ts`).
- **Every branch is written.** `keepWriting` writes the offers after the current chapter (`src/story/play.ts` lines 146, 154–158). It admits each one through `admit` only when a caller passes it, and says "without it every branch is written" (lines 133–135). `scripts/play.ts` calls it without `admit` (lines 39, 71).
- **A budget layer exists but is not used here.** `BudgetSource` carries `capUsd` (`src/llm/budget.ts` lines 18–34); `BuildBudget` admits calls against it (line 54); `withBudget` installs it (line 170); the call layer checks it (`src/llm/call.ts` lines 111–123). `scripts/eval-run.ts` line 128 uses it. The three story scripts do not.

Conclusion: no enforced cap exists for either step. Every bound below is **arithmetic, not enforcement**.

### 7.2 Step A: plans and route lists (approval 1)

Command template (short only: `--length` is left out, and only `medium` or `novel` can be passed, `scripts/plan-story.ts` lines 40–41):

```
npm run plan-story -- --world "The Adventures of Sherlock Holmes" --name "<protagonist>" --about "<one line>" --tone <light|wry|tense|dark> --person <second|third> --mode <close|alternating|narrator|time-jumps> --out <outside-git>/<plan>.json
```

Flags checked against source: `--world` and `--name` are required (`scripts/plan-story.ts` line 31); `--about`, `--tone` and `--person` (lines 22–24); `--mode` must be one of `TELLING_MODES` (lines 38–39), which are `close`, `alternating`, `narrator` and `time-jumps` (`src/story/plan-parts.ts` line 82); `--tone` is free text up to 60 characters and `--person` is `second` or `third` (`src/story/state.ts` lines 55–56); `--out` writes `{settings, plan}` (line 53).

What it prints:
- Planning calls with their costs (`console.table`, `scripts/plan-story.ts` lines 44–45).
- **Every route** as action ids and an ending (lines 51–52; `allRoutes`, `src/story/headless.ts` lines 24–46). A plan of 4 chapters is listable; more than 4 is not (`LISTABLE_CHAPTERS = 4`, line 21).
- The routes walk **legal** actions (`legalActions`, `src/story/state.ts` line 337). The reader is offered the largest combination of legal actions that passes the offer checks, at most `MAX_CHOICES = 4` (`src/story/state.ts` lines 563, 575–589, 629). So a printed id may not be offered at that node. Step A prints no offer sets; the first-choice options are the first action of each route, and later option sets are the legal actions after each prefix.
- A rejected plan prints its problems and writes no file (lines 47–50), and its calls are still billed.

Ceiling per plan: **$0.660** (§7.4).

### 7.3 Step B: play two routes per plan (approval 2, after step A)

Preconditions: the PM has picked two routes per plan from step A's printed output, each with **three** action ids that differ at the first id. The form is decided. For scene form, edit the settings in the plan file (local JSON edit, no model call; `state.ts` line 74 takes `outputCheck` only as `true`, line 76 takes `scenes` as a positive integer):

```
PLAN_FILE=<outside-git>/<plan>.json node -e 'const fs = require("fs"); const f = process.env.PLAN_FILE; const j = JSON.parse(fs.readFileSync(f, "utf8")); j.settings.scenes = 1; j.settings.outputCheck = true; fs.writeFileSync(f, JSON.stringify(j, null, 2));'
```

Play (one run per route; route A and route B use the same plan file and checkout):

```
npm run play -- --plan <outside-git>/<plan>.json --world "The Adventures of Sherlock Holmes" --choose <id1>,<id2>,<id3>
```

Flags checked: `--plan`, `--world`, `--choose`, `--stop-at` (`scripts/play.ts` lines 19–24). `--choose` takes one id per offered choice, in order. Without `--plan` the run uses the settlement fixture (lines 9, 34), so `--plan` is required. `play` prints the labels of each offer (line 63), not the ids, and prints the total on success (line 82).

Verify after each run, with no model call:

```
npm run export-story -- --story <Story ID> --out <outside-git>/<name>.md --heading "<Story n of m · World>"
```

`export-story` lists each offer with its id and marks the chosen one with `**chosen:**` (`scripts/export-story.ts` lines 66–71). A run is valid only if the marked ids equal the ids passed. An export needs a finished story (line 24).

**Failure modes** (from reading the source; the expression was reproduced in plain node, not with the script, so no model call was made):
- **Too few ids** (fewer than the route's three choices): at the first offer with no id left, `ask` is null (`scripts/play.ts` line 29, because `--choose` was given), so `ask!.question("> ")` throws `TypeError: Cannot read properties of null (reading 'question')` (line 66; reproduced with `node -e`). The throw skips the await of the in-flight chapter writes (lines 69, 76) and the cost line (line 82). The `finally` closes the database (lines 83–86). The error is printed and the exit code is set to 1 (lines 90–93). Writes still in flight may fail or stay partly written; their spend is recorded in `model_call` but not printed.
- **Too many ids:** extra ids are unused; the loop stops at the ending (lines 53–57). No error.
- **An id that is mistyped or not offered:** silently replaced by the first offer (line 65, `?? current.choices[0]`). The run completes. The export's `**chosen:**` marker shows it (lines 66–71). Discard such a run from the evidence.

### 7.4 The bound: arithmetic, not enforcement

Prices (`src/llm/prices.ts`): Luna's rate used for a ceiling is max(input 0.1, cache write 0.125) = 0.125 per million input tokens, and 0.5 output (lines 52–59). Terra's is max(1, 1.25) = 1.25 input and 5 output (lines 43–50). `requestCeilingUsd` multiplies tokens by these rates (lines 113–118). Model values in this section are USD per million tokens converted to dollars.

Fallback: with no `ANTHROPIC_API_KEY`, no fallback provider exists (`src/llm/providers.ts` lines 44–45 return null; `siteFallbackModelFor`, line 158). If the key is set, every request gains a fallback attempt at the same price. That is **not computed here**; the bound below assumes no fallback.

Caps at the longest chapter (5,000 words, `src/story/chapter-size.ts` line 10): `inputCapFor(r, w) = r + (w − 1,500) × 6` and `outputCapFor(r, w) = ceil(r × (1 + (w/1,500 − 1)/2) / 1,000) × 1,000` (`chapter-size.ts` lines 8, 12, 18, 25).
- Memory: input 141,000 (= 120,000 + 3,500 × 6), output 18,000 (`memory/record.ts` lines 22–23).
- Output check: input 81,000 (= 60,000 + 3,500 × 6); reading output 9,000 (`checks/output.ts` lines 21–25); repair output 13,000 exact, **14,000 used** because the function uses floating point and a whole thousand can round up.
- Choice wording: input 25,950 = `SMALL_INPUT_CAP` 20,000 (`telling/choices.ts` line 19) + (ceil(13,000 × 1.15) = 14,950 − 9,000); output 17,000 = `outputCapFor(12,000, 2,600)` (lines 26, 28, 39, 45).

**Step A, per plan: planReserve("short").** `COST.plan` (`service.ts` line 172) = 2 × Terra(120,000 in, 24,000 out) + 2 × 2 × Luna(60,000 in, 24,000 out), with the caps at `planner.ts` lines 410–412 and `leaks.ts` lines 132–134:
- 2 × [120,000 × 1.25 + 24,000 × 5] / 1e6 = 2 × 0.270 = 0.540
- 4 × [60,000 × 0.125 + 24,000 × 0.5] / 1e6 = 4 × 0.0195 = 0.078
- COST.plan = **0.618**

`FIXED_FACTS_USD` (`service.ts` line 138; caps `checks/invariants.ts` lines 22–25) = 2 × 2 × [60,000 × 0.125 + 6,000 × 0.5] / 1e6 = 4 × 0.0105 = **0.042**.

planReserve("short") (`service.ts` line 187) = 0.618 + 0.042 = **0.660**. It counts two planning requests (`service.ts` line 171); the planner's own call is single-attempt (`planner.ts` line 449, `noRetry: true`), so this is conservative. No casting or showrunner term applies to a short plan (`service.ts` lines 496; `showrunner/index.ts` line 70 gives 0 for short).

**Step B, per chapter write.** Each chapter, for the form stated:

| Component | Formula (source) | Scene form (product) | Chapter form (as written) |
|---|---|---|---|
| Writer attempts (ATTEMPTS = 2) | scene: 4 scenes × 0.0245 + 1 retry × 0.0305, where 0.0245 = [100,000 × 0.125 + 24,000 × 0.5] / 1e6 and 0.0305 = [100,000 × 0.125 + 36,000 × 0.5] / 1e6 (`service.ts` lines 124–132; `telling/write.ts` lines 66, 80–82; `llm/raise.ts` line 11). chapter: 0.018 + 0.022, from [80,000 × 0.125 + 16,000 × 0.5] / 1e6 and [80,000 × 0.125 + 24,000 × 0.5] / 1e6 (`service.ts` lines 112–117; `write.ts` lines 71–73) | 0.1285 | 0.040 |
| Polish | scene: 4 × [40,000 × 0.125 + 10,000 × 0.5] / 1e6 = 4 × 0.010 (`service.ts` lines 150–152; `telling/polish.ts` lines 12–14); chapter: 0.010 | 0.040 | 0.010 |
| Output check | 2 readings × 2 attempts × 0.014625 + 1 repair × 2 attempts × 0.017125, where 0.014625 = [81,000 × 0.125 + 9,000 × 0.5] / 1e6 and 0.017125 = [81,000 × 0.125 + 14,000 × 0.5] / 1e6 (`service.ts` lines 134–136) | 0.09275 | 0.09275 |
| Live gate share (LIVE_USD / CHAPTERS_AT_ONCE) | 3 × 0.05325 + 0.03825 + 2 × 0.008 = 0.214, from the memory caps, the repair caps and two embedding requests (`service.ts` lines 106, 148, 159) | 0.214 | 0.214 |
| Memory guard | two remember jobs at most, because a chapter may log 36 calls and a job is 16 (`memory/record.ts` lines 558, 570): 2 × [4 structured × 2 attempts × 0.026625 + 4 embedding requests × 0.008], where 0.026625 = [141,000 × 0.125 + 18,000 × 0.5] / 1e6 (`service.ts` lines 102–104) | 0.490 | 0.490 |
| Recall | 2 embedding requests × 0.008 (`telling/write.ts` lines 269–270; `service.ts` lines 99–100) | 0.016 | 0.016 |
| **Per chapter write** | | **0.98125** | **0.86275** |

The memory guard is the guard's maximum, not the typical cost: the constant's comment says a chapter normally takes about seven calls (`memory/record.ts` lines 553–557). The output check is counted even though the chapter form does not set `outputCheck`, so the chapter-form figure is a ceiling too. The live-gate share is counted on top of the memory guard, because the guard's coverage of those calls is not verified here; this makes the figure larger, not smaller.

**Wording.** PREPARE = 2 × ([25,950 × 0.125 + 17,000 × 0.5] / 1e6 + [25,950 × 0.125 + 2,000 × 0.5] / 1e6) = 2 × (0.0117438 + 0.0042438) = **0.031975** (`service.ts` line 154). It is counted for 9 chapters, the conservative set: chapter 1, four candidates after it, and four after the chosen chapter 2.

**Writes per route.** One current chapter, then up to four candidates after it, then up to four after the chosen chapter 2, then up to four after the chosen chapter 3: 1 + 4 + 4 + 4 = **13** writes, because each offer is capped at `MAX_CHOICES = 4` (`src/story/state.ts` lines 563, 137). The four keepWriting calls (`scripts/play.ts` lines 39, 71) each write only the offers of the chapter the reader is on (`src/story/play.ts` lines 146, 154–158).

**Per route, arithmetic:**

| Term | Scene form | Chapter form |
|---|---|---|
| 13 chapter writes × per-chapter | 13 × 0.98125 = 12.75625 | 13 × 0.86275 = 11.21575 |
| 9 wordings × PREPARE | 9 × 0.031975 = 0.287775 | 9 × 0.031975 = 0.287775 |
| **Worst case per route** | **13.044025 → $13.04** | **11.503525 → $11.50** |

**Tighter bound from a plan's printed routes.** Let B1 be the number of legal actions after chapter 1, and B2 and B3 the largest number after any chapter-2 and chapter-3 node, each at most 4. Then writes ≤ 1 + B1 + B2 + B3, and wordings ≤ 1 + B1 + B2, and the route ceiling is writes × per-chapter + wordings × 0.031975. Example: B1 = B2 = B3 = 2 gives 7 writes and 5 wordings: 7 × 0.98125 + 5 × 0.031975 = 7.028625 → $7.03 in scene form.

### 7.5 Measured versus worst case, side by side (labelled)

| Step | Measured (legacy, Terra writer, 3 chapters; not current; not a bound) | Worst case (current code; scripted run; not enforced; arithmetic) |
|---|---|---|
| Plan (step A) | 0.044–0.078 (rows 1–5, §4); script says "about $0.03 to $0.08" (`plan-story.ts` line 2) | **0.660** per plan |
| Route (step B) | 0.212–0.294 telling per story (16 outputs, §4), 8 writes each | **13.04** per route (scene form); **11.50** (chapter form) |
| Two routes for one plan | 0.42–0.59 | **26.09** (scene); **23.01** (chapter) |
| Four plans, two routes each | about 1.9–2.7 measured (4 plans and 8 routes), for comparison only | **106.99** (scene) = 4 × 0.660 + 8 × 13.044; **94.67** (chapter) = 4 × 0.660 + 8 × 11.504 |

The measured figures are not a ceiling: they were produced by a different writer, a shorter story, and chapter form.

### 7.6 Caps the PM can set (arithmetic only; none enforced)

- **Approval 1 (step A):** N plans × 0.660. For example, 4 plans: **2.64**.
- **Approval 2 (step B):** M routes × 13.04 (scene form) or × 11.50 (chapter form). For one plan's two routes: **26.09** or **23.01**.
- **Recommended order:** approve step A for the plans wanted. Pick the routes from its output. Approve step B for one plan's two routes first. Check each export's chosen markers (§7.3) and the printed total (`scripts/play.ts` line 82), then decide on the rest. The pre-run figure stays the arithmetic bound until the next item exists.
- **An enforced cap needs a code change** (outside this card): run each script under `withBudget` with a `BudgetSource` whose `capUsd` is the approved figure (`src/llm/budget.ts` lines 18–34, 54, 170; pattern at `scripts/eval-run.ts` line 128), or pass `admit` to `keepWriting` (`src/story/play.ts` lines 133–135, 137).
- After a run, `npm run report:cost -- --from <YYYY-MM-DD> --to <YYYY-MM-DD>` (`package.json`; `scripts/report-cost.ts` lines 17, 36–40) reconciles spend for a window from the local database (line 33 calls the lock imported at line 4).

## 8. Decision rules (copied from the card)

From card Q1, step 4: "Report failures by recurrence, not favourite phrasing. A safety leak, broken path or missing ending blocks that title. For repeated craft failures open one narrow follow-up: failing pair, suspected stage, one proposed change, matched rerun and unchanged routes to protect. Require human comparison before promotion. No model swap from a historical benchmark."

From card Q1, "Done": "If none qualify, B1 is blocked."

Status: ready for PM selection; titles cleared to enter B1: none yet.

## 9. Open items and gaps

- Not recorded anywhere in the repository: plan ids, run revisions, and each run's model and prompt version. The local `model_call` rows would show them. They were not read here.
- The fallback effect (an `ANTHROPIC_API_KEY` in the environment) is not computed. Check the environment before step B.
- Offers versus legal actions (§7.2): step A prints legal routes, not offer sets. A printed id may not be offered. The export check in §7.3 catches this only after the money is spent.
- The bound takes the guard's maximum for memory (§7.4). A cheaper figure needs measurement, not a reading of the code.
- The product form is not what the three scripts build by default (§3). The PM chooses the form before step B.
- The earlier $3 cap is withdrawn: it was not a bound, and the arithmetic bound for one route is larger than that.
