# Short routes inventory and review protocol · 16 December 2026

Status: ready for PM selection; paid runs BLOCKED (§6, item 1); titles cleared to enter B1: none yet.

Extends [the short-story quality assessment of 11 December](short-quality-assessment-2026-12-11.md). Card: [Q1 in plan/roadmap/01-evidence.md](../../plan/roadmap/01-evidence.md#q1). Board: [plan/roadmap/README.md](../../plan/roadmap/README.md).

Base: branch `roadmap/p0-fix2-q1` from `roadmap/phase-0` at `98bdf47`, which contains round 1 (`47bc21a`). Since `12b170e`, none of the files this note cites has changed except `scripts/report-cost.ts`, `scripts/report-reading.ts`, `package.json`, `plan/roadmap/01-evidence.md` and this note. No provider, call, price, service, planner, leaks, polish, writer, state, play, terms or script file it cites changed. Read-only work: no model call, no database write, no npm script run, no prompt or code change.

Reference keys: **ARCH** = `docs/ARCHITECTURE.md`; **S** = the 11 December assessment; **H** = a story file's own header table; **stats** = `docs/stories-to-vet/quality/stats.md`. Models: Terra = `gpt-6.1-terra`, Luna = `gpt-6-luna`, Sol = `gpt-6.2-sol` (`src/llm/prices.ts:43, 52, 35`). Short code paths: `planner.ts`, `service.ts`, `leaks.ts`, `prompt-version.ts`, `state.ts`, `play.ts` and `headless.ts` are under `src/story/`; `providers.ts`, `prices.ts`, `budget.ts` and `call.ts` under `src/llm/`; `telling/…`, `checks/…` and `memory/…` under `src/story/`.

## 1. Summary

- **Paid runs stay BLOCKED.** The figures below are conditional estimates: arithmetic from source constants. No script enforces them. A paid run needs the pre-flight in §7.2 and the PM's decision in §6, item 1.
- **16 complete short-route outputs exist, and all are legacy.** Each has 3 chapters and 2 choices, the legacy short length (`src/story/terms.ts` line 24). The current short has **4 chapters** (`terms.ts` line 18) and **3 choices**. Current pool and author stories are written in scenes with the output check on (`src/story/pool.ts` lines 413–414; `src/story/author-story.ts` lines 271–272).
- **None ran at current settings.** The writer changed to Luna at `xhigh` in `3e4a38e` (10 December). Chapter count and chapter form also differ (§3).
- **The fallback provider is on whenever `LLM_FALLBACK_API_KEY` or `ANTHROPIC_API_KEY` is set.** Its default model is `claude-haiku-5-5`, billed at long-context rates above 100,000 input tokens (§7.1, §7.6). A shell that sets `ANTHROPIC_API_KEY` turns it on unless the pre-flight in §7.2 removes it.
- **Conditional estimates with the fallback removed (arithmetic, not enforced):** a plan (step A) **$0.74**; a route (step B) **$11.22** in scene form, the product's form, or **$8.97** in chapter form, the form a script builds unless its settings are edited (§7.5).
- **Conditional estimates with the fallback enabled (deliberate only):** a plan **$0.84**; a route **$23.76** (scene) or **$21.40** (chapter) (§7.6).
- **Measured legacy costs, not conditional estimates:** plan $0.044–$0.078; route telling $0.212–$0.294 (§7.7).
- **Corrections from round 1 (§7.8):** the route conditional estimate moves from $13.04 (scene) and $11.50 (chapter) to $11.22 and $8.97. Round 1 charged the memory guard to all 13 chapter writes. Remember jobs run for the four chapters the reader reaches, and the per-chapter figure is the guard's full allowance, not two jobs.
- **Approval order:** step A first (plans and their printed route lists). Step B needs a second approval, after the PM has picked route ids from step A's output.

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

**Settings the three scripts write.** `plan-story` writes `settings` from `Settings.parse({protagonist, tone, person, canon})` (`scripts/plan-story.ts` line 37). It sets neither `scenes` nor `outputCheck`, so a plan made by the script runs in **chapter form** (1,200–1,600 words per chapter, no output check) unless the operator edits the settings before playing (§7.4). `play` reads the file's settings unchanged (`scripts/play.ts` line 34).

**Basis for the unknown rows.** Run revisions are not recorded. The exports were made on 9–10 December (§2), and stats 3 places the quality runs before `9588627`, an ancestor of `3e4a38e`. On every checked revision before `3e4a38e` the writer was Terra. These rows are legacy on the writer criterion alone; I did not assign a model beyond the code window.

**Not in the code path.** `roleChoice` uses the site table and ignores `LLM_PRIMARY_*` variables (`providers.ts:137–140`). A reader's own key would change the model (`scopedChoice`). Neither is recorded in an export.

Pack and genre: packs first appear after 3c0cb25 (`git ls-tree` at 3c0cb25 lists none). The pre-pack mystery prompts "keep the versions they were frozen at" (`src/story/prompt-version.ts` lines 7–8). HEAD has `packs/genre/mystery@1`, `mystery@2` and `romance@2`.

## 4. Measured costs (labelled; not conditional estimates)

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

ARCH 984 records $1.49 for its five runs, including one discarded plan. The `play` header says "about $0.25 a story" (`scripts/play.ts` line 2). Neither is a conditional estimate.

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

1. **Paid runs stay BLOCKED.** Unblock only if you either (a) accept the conditional estimates in §7.5 (fallback removed) or §7.6 (fallback deliberately on), with the pre-flight in §7.2 in place; or (b) require a code-level cap first (a `--max-usd` guard in `plan-story` and `play`, outside this card). No script enforces any of them today.
2. **Pilot worlds.** Nothing in the repository defines them: the word appears in `plan/roadmap/` and in one eval fixture's prose, not in a world file or script. `curation/` holds two world files, `the-adventures-of-sherlock-holmes.json` and `pride-and-prejudice.json`, and none for Styles. Likely pilots: Holmes and Pride and Prejudice.
3. **Tones.** Use the product's tone set, `light`, `wry`, `tense`, `dark` (`src/story/terms.ts` line 35; the authored path validates against it, `src/story/author-story.ts` line 47). The legacy tone strings in §2 (grim, warm, dry and wary) are not in that set.
4. **Approval 1: step A only** (§7.3): N plans and their printed route lists, nothing more. Conditional estimate per plan: $0.74 with the fallback removed, $0.84 with it on (§7.5, §7.6). The legacy outputs are not step-B candidates: no export records its plan id (§2, §9), and they have 2 choices, not 3.
5. **Routes.** After step A, pick two routes per plan that differ at the first choice, from the printed ids (§7.3).
6. **Form.** Scene form (`scenes: 1` and `outputCheck: true`, the form readers get) or chapter form (the script's default). Choose before step B. The conditional estimate differs (§7.5).
7. **Approval 2: step B only** (§7.4), with the conditional estimate for the routes chosen: per route $11.22 (scene) or $8.97 (chapter) with the fallback removed, or $23.76 or $21.40 with it on (§7.5, §7.6), plus the plan.
8. **B1** stays blocked until a route pair passes the matrix on current settings.

## 7. Two-step run list (not approved; paid runs BLOCKED)

**Status: blocked.** No paid command may run until §6, item 1 is decided. Each figure is either a **conditional estimate** (arithmetic from source constants; nothing enforces it) or a **measured cost** (from the legacy headers, §4). None is a forecast.

### 7.1 Fallback: what turns it on and what it uses (verified)

- **Variables that turn it on:** `LLM_FALLBACK_API_KEY`, else `ANTHROPIC_API_KEY` (`src/llm/providers.ts` line 44: `env[LLM_FALLBACK_API_KEY] ?? env[ANTHROPIC_API_KEY]`; line 45 returns null without a key). A non-empty value turns it on. An empty `LLM_FALLBACK_API_KEY` turns it off even when `ANTHROPIC_API_KEY` is set, because `??` keeps the empty string.
- **Model and endpoint:** `claude-haiku-5-5` for both tiers by default (`providers.ts` line 35). Line 51: the strong model is `LLM_FALLBACK_MODEL_STRONG` or the default, and the small model is `LLM_FALLBACK_MODEL_SMALL` or the strong one. The endpoint is `https://api.anthropic.com/v1` unless `LLM_FALLBACK_BASE_URL` is set (line 49). `LLM_FALLBACK_NAME` (line 48) and `LLM_FALLBACK_REASONING_*` (line 52) matter only when a key is set.
- **Where the two steps reach it:**
  - Structured story-stage calls on the site's key: `src/llm/call.ts` lines 88–96 give the call one fallback attempt after its two primary attempts (`siteFallback(ctx.tier)`), when `keyOwner` is null and the stage is a story stage (`src/llm/spend.ts` line 29). Small-tier calls (leak checks, output check, memory, memory repair, wording and title) use `LLM_FALLBACK_MODEL_SMALL`.
  - Streamed prose: `src/story/telling/stream.ts` line 81 (`siteFallback("strong")`, only when `noRetry` is not set), and the chapter writer's own fallback attempt, `src/story/telling/write.ts` lines 299–300 and 390.
  - Not reached: the planner (`src/story/planner.ts` line 449, `noRetry: true`), polish (`src/story/telling/polish.ts` line 102, `noRetry: true`), and each scene or chapter stream attempt (`write.ts` lines 368 and 434, `noRetry: true`). The writer's own failure budget (`write.ts` lines 300 and 390) covers its fallback.
- **Other triggers: none found.** No `dotenv`, `loadEnvFile` or `--env-file` appears in `src/`, `scripts/`, `package.json` or `tsconfig.json`. `LLM_PRIMARY_*` is read only by `modelsFor` (`providers.ts` lines 168–172). Every story call in the two steps passes its own model choice, so `callStructured` never reaches `modelsFor` (its fallback to it is `call.ts` line 90): the planner (`planner.ts` line 449), leak checks (`src/story/leaks.ts` line 302), output check (`src/story/checks/output.ts` lines 211, 248), memory (`src/story/memory/record.ts` lines 513, 645), memory repair (`src/story/memory/repair.ts` line 73), polish (`polish.ts` line 101), wording and title (`src/story/telling/choices.ts` lines 389, 472) and the chapter writer (`write.ts` line 277). So `LLM_PRIMARY_*` cannot change the models in these steps.

### 7.2 Pre-flight (mandatory before both steps)

Every paid command in §7.3 and §7.4 is prefixed with `env -u ANTHROPIC_API_KEY -u LLM_FALLBACK_API_KEY`. With both removed, `readProvider("LLM_FALLBACK")` returns null (`providers.ts` line 45), `siteFallback` returns null (lines 161–165), and no call in §7.1 gets a fallback attempt. The models then come from the site table (`providers.ts` lines 126–128), so the conditional estimates in §7.5 describe the only configuration these commands can run.

The guard fails closed because it runs inside the same process as the paid command and replaces it with `exec` only if the check passes: if the check cannot run, or a fallback key is present, the paid command never starts. Put `<paid command>` after the final `sh`, for example `npm run plan-story -- <arguments of §7.3>`:

```
env -u ANTHROPIC_API_KEY -u LLM_FALLBACK_API_KEY sh -c 'if [ -n "${ANTHROPIC_API_KEY+set}${LLM_FALLBACK_API_KEY+set}" ]; then echo "refusing: a fallback key reaches the paid command" >&2; exit 1; fi; exec "$@"' sh <paid command>
```

It prints no key value. It proves only that these two names are absent from the paid command's environment; it does not prove the run stays inside the figures of §7.5, which are conditional estimates (see §7.5). For information, this lists the fallback key names set in the current shell (names only):

```
env | cut -d= -f1 | grep -x -E 'ANTHROPIC_API_KEY|LLM_FALLBACK_API_KEY' || echo "no fallback key name set in this shell"
```

### 7.3 Step A: plans and route lists (approval 1)

Command. `--length` is omitted, which is the short length; the script accepts only `medium` or `novel` for it (`scripts/plan-story.ts` lines 40–41):

```
env -u ANTHROPIC_API_KEY -u LLM_FALLBACK_API_KEY sh -c 'if [ -n "${ANTHROPIC_API_KEY+set}${LLM_FALLBACK_API_KEY+set}" ]; then echo "refusing: a fallback key reaches the paid command" >&2; exit 1; fi; exec "$@"' sh npm run plan-story -- --world "The Adventures of Sherlock Holmes" --name "<protagonist>" --about "<one line>" --tone <light|wry|tense|dark> --person <second|third> --mode <close|alternating|narrator|time-jumps> --out <outside-git>/<plan>.json
```

Flags, checked against source: `--world` and `--name` are required (`scripts/plan-story.ts` line 31); `--about`, `--tone` and `--person` (lines 22–24); `--mode` must be one of `TELLING_MODES` (lines 38–39; `src/story/plan-parts.ts` line 82); `--tone` accepts free text up to 60 characters and `--person` is `second` or `third` (`src/story/state.ts` lines 55–56); `--out` writes `{settings, plan}` (line 53). Repeat for Pride and Prejudice with `--world "Pride and Prejudice"`.

What it prints:
- Each planning call with its cost (`console.table`, lines 44–45).
- For a plan of 4 chapters or fewer, every route as action ids and an ending (lines 51–52; `allRoutes`, `src/story/headless.ts` lines 24–46). A longer plan prints its description instead (line 51), because `allRoutes` throws above `LISTABLE_CHAPTERS = 4` (`headless.ts` lines 21, 25).
- The routes walk **legal** actions (`legalActions`, `src/story/state.ts` line 337). The reader is offered the largest combination of legal actions that passes the offer checks, between 2 and `MAX_CHOICES = 4` (`state.ts` lines 137, 563, 574–588, 629). So a printed id may not be offered at that node. Step A prints no offer sets.
- A rejected plan prints its problems and writes no file (lines 47–50). Its calls are still billed, and the printed table shows them.

Conditional estimate per plan: **$0.738** with the fallback removed (§7.5); **$0.837** with it on (§7.6).

### 7.4 Step B: play two routes per plan (approval 2, after step A)

Preconditions: the PM has picked two routes per plan from step A's output, each with **three** action ids that differ at the first id; the form is decided; and the command below runs through the §7.2 wrapper, which prints nothing when its check passes and refuses, with a message, when a fallback key is present.

For scene form, add two settings keys to the plan file. This is a local JSON edit with no model call. `state.ts` line 74 accepts `outputCheck` only as `true`; line 76 accepts `scenes` as a positive integer, and `1` is the scene form's version (`SCENES_VERSION`, line 47):

```
PLAN_FILE=<outside-git>/<plan>.json node -e 'const fs = require("fs"); const f = process.env.PLAN_FILE; const j = JSON.parse(fs.readFileSync(f, "utf8")); j.settings.scenes = 1; j.settings.outputCheck = true; fs.writeFileSync(f, JSON.stringify(j, null, 2));'
```

Play (one run per route; route A and route B use the same plan file and checkout):

```
env -u ANTHROPIC_API_KEY -u LLM_FALLBACK_API_KEY sh -c 'if [ -n "${ANTHROPIC_API_KEY+set}${LLM_FALLBACK_API_KEY+set}" ]; then echo "refusing: a fallback key reaches the paid command" >&2; exit 1; fi; exec "$@"' sh npm run play -- --plan <outside-git>/<plan>.json --world "The Adventures of Sherlock Holmes" --choose <id1>,<id2>,<id3>
```

Flags checked (`scripts/play.ts` lines 19–24): `--plan`, `--world`, `--choose` (comma-separated, one id per offer, in order) and `--stop-at`. Without `--plan` the run uses the settlement fixture (lines 9, 34), so `--plan` is required. `play` prints the story id (line 37), the label of each offer (line 63, not the id), and the total on success (line 82).

Verify each run, with no model call:

```
npm run export-story -- --story <Story ID> --out <outside-git>/<name>.md --heading "<Story n of m · World>"
```

`export-story` lists each offer with its id and marks the chosen one with `**chosen:**` (`scripts/export-story.ts` lines 66–71). A run is valid only if the marked ids equal the ids passed. It exports only a finished story (line 24).

**Failure modes** (read from the source; the TypeError message was reproduced with plain `node`, and no script was run):
- **Too few ids** (fewer than the route's three choices): at the first offer with no id left, `ask` is null, because `--choose` was given (`scripts/play.ts` line 29). `ask!.question("> ")` then throws `TypeError: Cannot read properties of null (reading 'question')` (line 66). The throw skips the await of the chapter writes still in flight (lines 69, 76) and the cost line (line 82). The `finally` block closes the database (lines 83–86). The error is printed and the exit code set to 1 (lines 90–93). Writes still in flight may fail or stay partly written; their spend is recorded in `model_call` but not printed.
- **Too many ids:** extra ids are unused. The loop stops at the ending (lines 53–57). No error.
- **A mistyped id, or one not offered:** replaced by the first offer (line 65, `?? current.choices[0]`). The run completes, and the export's `**chosen:**` marker shows the substitution (`export-story.ts` lines 66–71). Discard such a run from the evidence.

### 7.5 Conditional estimates with the fallback removed (arithmetic, not enforced)

Prices (`src/llm/prices.ts`, USD per million tokens; a ceiling uses the higher of the input and cache-write rates): Terra 1.25 input and 5 output (lines 43–50); Luna 0.125 and 0.5 (lines 52–59); Haiku 0.125 and 0.5 up to 100,000 input tokens (lines 16–23). `requestCeilingUsd` (lines 113–118) multiplies each cap by these rates. Cache reads are not counted. Each term below is the conditional estimate for one kind of call at its cap.

**These are conditional estimates, not guaranteed ceilings** (round-3 review, not re-derived here). The plan figure assumes one leak-check batch per check, and `src/story/leaks.ts` lines 249–261 can bill several. The route figures treat reservation sizes as hard limits, but `src/story/chapter-size.ts` lines 15–25 scales from the actual prose without clamping at 5,000 words, and `src/story/telling/choices.ts` lines 39–45 uses actual bytes and words. Only a code-level cap (§7.9) turns any of them into a limit, so paid runs stay blocked until the PM either accepts them as estimates or a cap exists.

**Plan (step A), per plan:**

| Term | Source and arithmetic | Conditional estimate |
|---|---|---|
| Two planning requests, one attempt each (Terra, high) | `planner.ts` line 449 (`noRetry`); caps lines 410–412. 2 × [120,000 × 1.25 + 24,000 × 5] / 1e6 = 2 × 0.270 | 0.540 |
| Two leak checks, one per plan checked (`planner.ts` lines 474, 483). Each check makes one call per batch, and a second if the first's verdict count is malformed (`leaks.ts` lines 297, 302); two attempts each; Luna at 60,000 / 24,000 (lines 132–134). One batch per check assumed (B = 1) | 2 checks × 2 calls × 2 attempts × [60,000 × 0.125 + 24,000 × 0.5] / 1e6 = 8 × 0.0195 | 0.156 |
| Fixed-facts allowance: two tries, two attempts each (`src/story/checks/invariants.ts` lines 22–25). `plan-story` does not run it (only `src/story/pool.ts` line 216 does), so this is a conservative allowance | 2 × 2 × [60,000 × 0.125 + 6,000 × 0.5] / 1e6 = 4 × 0.0105 | 0.042 |
| **Plan conditional estimate, B = 1** | | **0.738** |

Each further batch in a check adds 0.078 (0.117 with the fallback). The batch count is not visible before a run; the planning calls printed afterwards show it (§7.3).

**Per chapter write (step B).** Each row is one chapter:

| Component | Source and arithmetic | Scene form | Chapter form |
|---|---|---|---|
| Writer | Scene: a chapter has 3 or 4 scenes (`src/story/scenes.ts` lines 24, 42–45), and the conditional estimate takes 4. Each scene is one call (`write.ts` line 368, `noRetry`) at 24,000 output, or 36,000 after a cut-off (lines 80, 377). Failures per chapter are at most two (`write.ts` lines 300, 390), so at most 4 + 2 = 6 calls, each priced at 36,000 (a ceiling): 6 × [100,000 × 0.125 + 36,000 × 0.5] / 1e6. Chapter: two attempts at most (lines 66, 421–422), the first at 16,000 output (line 71) and a retry at the raised 24,000 after a cut-off (line 442; `src/llm/raise.ts` line 11): 0.018 + 0.022 | 0.183 | 0.040 |
| Polish | Scene: one call per scene at 40,000 input and 10,000 output (`src/story/telling/polish.ts` lines 12–14, 102): 4 × 0.010. Chapter: one call, 0.010 | 0.040 | 0.010 |
| Output check | Two readings and one repair, two attempts each (`src/story/checks/output.ts` lines 26–27; `service.ts` line 136): 2 × 2 × [81,000 × 0.125 + 9,000 × 0.5] / 1e6 + 2 × [81,000 × 0.125 + 14,000 × 0.5] / 1e6 | 0.09275 | 0.09275 |
| Live gate share (`LIVE_USD / CHAPTERS_AT_ONCE`, `service.ts` lines 106, 148, 159): three contradiction checks at 141,000 / 18,000 (`memory/record.ts` lines 25–27), two attempts each; one repair at 81,000 / 18,000 (`memory/repair.ts` line 16; `service.ts` line 87), two attempts; two embedding requests | 3 × 2 × 0.026625 + 2 × 0.019125 + 2 × 0.008 | 0.214 | 0.214 |
| Recall: two embedding requests (`write.ts` lines 269–270; `service.ts` lines 99–100) | 2 × 0.008 | 0.016 | 0.016 |
| **Per chapter write** | | **0.54575** | **0.37275** |

The writer's reservation counts one retry where the loop allows two failures (`service.ts` line 132; §7.9). This conditional estimate counts the loop.

**Memory guard, per chapter.** `rememberRead` checks chapters 1 up to the one the reader is on, two at most per call, and skips a chapter once `givenUp` says its calls are used (`src/story/play.ts` lines 150, 186, 189–201; `src/story/memory/record.ts` lines 558, 563–571). A job starts only while the chapter has 20 or fewer logged calls, because a job is counted at 16 (`record.ts` line 560: two attempts each on 4 structured calls and 4 embedding requests, lines 25–29). Without the fallback a chapter therefore logs at most 36 calls (`record.ts` line 558). The conditional estimate prices each call at the most expensive kind, a structured call at its caps, $0.026625 (`service.ts` lines 102–104): **36 × 0.026625 = 0.9585** per chapter. The reader reaches four chapters: **4 × 0.9585 = 3.834** per route.

**Wording and title, per chapter that carries offers** (chapter 1, four candidates after it, and four after the chosen chapter 2: 9 chapters, `src/story/play.ts` lines 146, 154–158; `state.ts` lines 137, 563). The reservation's caps (`service.ts` line 154; `choices.ts` lines 19, 26, 28, 45) are 25,950 input, 17,000 output for the wording and 2,000 output for the title: 2 × ([25,950 × 0.125 + 17,000 × 0.5] + [25,950 × 0.125 + 2,000 × 0.5]) / 1e6 = 0.031975. The title's own input cap is lower (20,000, `choices.ts` line 472), so the conditional estimate is conservative.

**Per route** (13 chapter writes: one current chapter, four candidates after it, and four after each of the chosen chapters 2 and 3; `state.ts` lines 137, 563; `play.ts` lines 146, 154–158):

| Term | Scene form | Chapter form |
|---|---|---|
| 13 chapter writes | 13 × 0.54575 = 7.09475 | 13 × 0.37275 = 4.84575 |
| Memory guard, four chapters | 4 × 0.9585 = 3.834 | 4 × 0.9585 = 3.834 |
| Wording and title, nine chapters | 9 × 0.031975 = 0.287775 | 9 × 0.031975 = 0.287775 |
| **Route conditional estimate** | **11.216525 → $11.22** | **8.967525 → $8.97** |

**Tighter figure from a printed plan (optional, after step A).** Let B1 be the most legal actions after chapter 1, and B2 and B3 the most after any chapter-2 or chapter-3 node (each at most 4). A route then writes at most 1 + B1 + B2 + B3 chapters and wordings at most 1 + B1 + B2. Example: B1 = B2 = B3 = 2 gives 7 writes and 5 wordings, so the route is $7.81 in scene form or $6.60 in chapter form, with the fallback removed. The memory term is unchanged.

### 7.6 Conditional estimates with the fallback enabled (deliberate only; separate from §7.5)

Haiku prices (`src/llm/prices.ts` lines 16–23): up to 100,000 input tokens its ceilings equal Luna's (0.125 input, 0.5 output). Above that the whole request is billed at long-context rates, 0.625 input and 2.5 output (lines 21–22, 116). The memory and live checks run at 141,000 input tokens, so one fallback attempt there costs 0.133125 = [141,000 × 0.625 + 18,000 × 2.5] / 1e6.

Calls that gain one fallback attempt: leak checks, the fixed-facts allowance, output-check readings and repair, the live gate's checks and repair, memory calls, and wording and title. Not: the planner and polish (`noRetry`), and the writer, which has its own failure budget (§7.1).

**Plan (step A), fallback on, B = 1:**

| Term | Conditional estimate |
|---|---|
| Planner (no fallback) | 0.540 |
| Leak checks: 2 checks × 2 calls × (2 attempts + 1 fallback) × 0.0195 | 0.234 |
| Fixed-facts allowance: 2 tries × (2 attempts + 1 fallback) × 0.0105 | 0.063 |
| **Plan conditional estimate, fallback on** | **0.837** |

**Per chapter write, fallback on:**

| Component | Scene form | Chapter form |
|---|---|---|
| Writer: scene (4 + 3) × 0.0305, three failures allowed, the third on the fallback (`write.ts` lines 299–300, 390). Chapter: three attempts, the first at 16,000 output and the others at 24,000: 0.018 + 0.022 + 0.022 | 0.2135 | 0.062 |
| Polish (no fallback) | 0.040 | 0.010 |
| Output check: readings 2 × 3 × 0.014625; repair 3 × 0.017125 | 0.139125 | 0.139125 |
| Live gate: 3 × (2 × 0.026625 + 0.133125) + 3 × 0.019125 + 2 × 0.008 | 0.6325 | 0.6325 |
| Recall (no fallback) | 0.016 | 0.016 |
| **Per chapter write** | **1.041125** | **0.859625** |

The chapter writer's reservation includes the same fallback term when a fallback is configured (`service.ts` lines 113–117), so its 0.062 matches the code's own figure.

**Memory guard, fallback on.** A call now logs up to three attempts, so a job logs up to 20 (4 × 3 + 4 × 2), and the guard's 16 no longer holds. A job still starts only while the chapter has 20 or fewer logged calls (`record.ts` lines 558, 560, 563–571), so a chapter can log 40. Counted by calls: each fallback attempt follows two primary attempts of its own call, so 40 calls hold at most 13 groups of three plus one call. The most is 13 × (2 × 0.026625 + 0.133125) + 0.026625 = 13 × 0.186375 + 0.026625 = **2.4495** per chapter, and **4 × 2.4495 = 9.798** per route. This counts calls. It is not the job-by-job maximum.

**Per route, fallback on:**

| Term | Scene form | Chapter form |
|---|---|---|
| 13 chapter writes | 13 × 1.041125 = 13.534625 | 13 × 0.859625 = 11.175125 |
| Memory guard, four chapters | 9.798 | 9.798 |
| Wording and title, nine chapters (0.031975 + 0.0159875 each) | 9 × 0.0479625 = 0.4316625 | 0.4316625 |
| **Route conditional estimate** | **23.764288 → $23.76** | **21.404788 → $21.40** |

### 7.7 Measured costs from legacy runs, beside the conditional estimates

| | Measured cost (legacy: Terra writer, 3 chapters, 2 choices; not a conditional estimate) | Conditional estimate, fallback removed | Conditional estimate, fallback on |
|---|---|---|---|
| Plan (step A) | 0.044–0.078 (rows 1–5, §4) | 0.738 | 0.837 |
| Route, scene form (step B) | 0.212–0.294 telling per story (16 outputs, §4) | 11.22 | 23.76 |
| Route, chapter form (step B) | as above | 8.97 | 21.40 |
| One plan with its two routes, scene form | 0.42–0.59 | 23.17 | 48.37 |
| One plan with its two routes, chapter form | 0.42–0.59 | 18.67 | 43.65 |
| Whole design: 4 plans, 8 routes, scene form | none measured | 92.68 | 193.46 |
| Whole design: 4 plans, 8 routes, chapter form | none measured | 74.69 | 174.59 |

The measured figures come from a different writer, a shorter story and two choices, so they are not comparable with the conditional estimates.

### 7.8 What changed from round 1, and why

- **Route conditional estimate, $13.04 → $11.22 (scene); $11.50 → $8.97 (chapter).** Round 1 charged the memory guard to all 13 chapter writes. Remember jobs run only for the chapters the reader reaches (`play.ts` lines 150, 186, 189–201), which is four, so the term is 4 × 0.9585.
- **Memory per chapter, 0.49 → 0.9585.** Round 1 took two full jobs. The guard allows 36 logged calls (`record.ts` lines 558, 563–571).
- **Scene writer, 0.1285 → 0.183.** The loop allows two failures per chapter (`write.ts` lines 300, 390), so six calls, not five. The chapter writer is unchanged at 0.040 (two attempts, the first at 16,000 output).
- **Plan, 0.660 → 0.738.** The planner checks each plan it accepts (`planner.ts` lines 474, 483), and each check may make a second call per batch (`leaks.ts` lines 297, 302). Round 1 counted one call.
- **New in round 2:** the fallback conditional estimates (§7.6) and the pre-flight (§7.2).

### 7.9 Approvals, caps, and what enforces nothing

- **Approval 1 (step A):** N plans × 0.738 with the fallback removed, or × 0.837 with it on. Four plans: 2.95, or 3.35.
- **Approval 2 (step B):** M routes × 11.22 (scene) or × 8.97 (chapter), or × 23.76 or × 21.40 with the fallback on, plus the plan. One plan's two routes with the plan: 23.17 (scene) or 18.67 (chapter); 48.37 or 43.65 with the fallback on.
- **Nothing enforces these figures.** The site's daily and monthly limits (`src/story/service.ts` lines 67–76) are checked only where a call reserves spend (`roomFor`, lines 199–204; `reserve`, lines 239–243). These scripts never reserve, and `planStory` has no reservation (`src/story/planner.ts`). `withBudget` (`src/llm/budget.ts` line 170) is not installed by them either.
- **The code's own reservations are lower in places than these conditional estimates.** Memory counts two jobs (`service.ts` lines 102–104). The scene writer counts one retry (line 132). The plan counts one leak call per check (line 172). The memory, wording and plan terms count no fallback (lines 102–104, 154, 172). These conditional estimates count what the code can do, not what its reservations hold.
- **A code-level cap** (outside this card): a `--max-usd` guard in `plan-story` and `play` that runs the work under `withBudget`, with a `BudgetSource` whose `capUsd` is the approved figure (`src/llm/budget.ts` lines 18–34 and 170; `scripts/eval-run.ts` line 128 is the pattern). Alternatively pass `admit` to `keepWriting` (`src/story/play.ts` lines 133–137) so that each chapter written ahead must be admitted.
- **After a run:** `plan-story` prints each planning call (lines 44–45), and `play` prints its total on success (line 82). `npm run report:cost -- --from <YYYY-MM-DD> --to <YYYY-MM-DD>` reconciles spend for a window. It is read-only: it opens one read-only transaction (`scripts/report-cost.ts` line 56). It reads whichever database `DATABASE_URL` names, and the local one when it is unset (lines 1–3, 53). It is **not** locked to the local database: it has no `lockToLocalDatabase` call, unlike `plan-story` (line 17), `play` (line 18) and `export-story` (line 15), which lock to it, so their calls land there. The report can therefore read the production ledger if `DATABASE_URL` names it. The C1 card still calls it "a read-only local `report:cost` script" (`plan/roadmap/01-evidence.md` line 60); that wording is out of date. `report:reading` (M3) is the same kind of tool (`scripts/report-reading.ts` lines 1–3; `plan/roadmap/01-evidence.md` line 38). Neither report is used in the two steps.

## 8. Decision rules (copied from the card)

From card Q1, step 4: "Report failures by recurrence, not favourite phrasing. A safety leak, broken path or missing ending blocks that title. For repeated craft failures open one narrow follow-up: failing pair, suspected stage, one proposed change, matched rerun and unchanged routes to protect. Require human comparison before promotion. No model swap from a historical benchmark."

From card Q1, "Done": "If none qualify, B1 is blocked."

Status: ready for PM selection; titles cleared to enter B1: none yet.

## 9. Open items and gaps

- Not recorded anywhere in the repository: plan ids, run revisions, and each run's model and prompt version. The local `model_call` rows would show them. They were not read here.
- The fallback's conditional estimates (§7.6) cover the default fallback model, Haiku, at the prices in `src/llm/prices.ts`. Another `LLM_FALLBACK_MODEL_*` value changes the figures. A model with no price entry is reserved at $0.20 per attempt (`src/story/service.ts` line 94; `UNKNOWN_CALL_USD`, `src/llm/spend.ts` line 35).
- Offers versus legal actions (§7.3): step A prints legal routes, not offer sets. A printed id may not be offered. The export check in §7.4 catches this only after the money is spent.
- The memory conditional estimate counts calls (§7.5, §7.6); it is not the job-by-job maximum. A tighter figure needs the job sequence and the real job composition, which are not visible in the code alone.
- The leak-check batch count (§7.5) is not visible before a run.
- The product form is not what the three scripts build by default (§3). The PM chooses the form before step B.
- The C1 card (`plan/roadmap/01-evidence.md` line 60) calls `report:cost` local and read-only. The report reads whichever database `DATABASE_URL` names (§7.9). The card owner should correct that wording.
- The earlier $3 cap is withdrawn: it was not a conditional estimate, and the arithmetic conditional estimate for one route is larger than that.
