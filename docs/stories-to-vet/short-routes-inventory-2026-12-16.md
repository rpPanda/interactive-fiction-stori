# Short routes inventory and review protocol · 16 December 2026

Status: ready for PM selection; titles cleared to enter B1: none yet.

Extends [the short-story quality assessment of 11 December](short-quality-assessment-2026-12-11.md). Card: [Q1 in plan/roadmap/01-evidence.md](../../plan/roadmap/01-evidence.md#q1). Board: [plan/roadmap/README.md](../../plan/roadmap/README.md).

Base: branch `roadmap/p0-q1` at `07120ee`. Read-only work: no model call, no database, no prompt or code change. Method: `git show`, `git ls-tree`, `git grep`, `grep`, `sed` on the working tree and the cited revisions; `package.json` read with `node -e`. Codegraph reported this worktree as unindexed, so Read and Grep were used.

Reference keys: **ARCH** = `docs/ARCHITECTURE.md`; **S** = the 11 December assessment; **H** = a story file's own header table; **stats** = `docs/stories-to-vet/quality/stats.md`. Model names: Terra = `gpt-6.1-terra`, Luna = `gpt-6-luna`, Sol = `gpt-6.2-sol` (`src/llm/prices.ts:43, 52, 35`). Short code paths: `planner.ts`, `service.ts`, `leaks.ts`, `prompt-version.ts` and `state.ts` are under `src/story/`; `providers.ts` and `prices.ts` under `src/llm/`; `telling/…` and `checks/…` under `src/story/`.

## 1. Summary

- **16 complete short-route outputs** exist in the repository. Each reads 3 chapters (`## 1`–`## 3` headings; stats lists 3 chapters per story). Full list in §2.
- **None ran at current settings.** The current site writer is Luna at `xhigh` (§3). The writer was Terra at `high` in each revision I checked before the Luna writer landed (`3e4a38e`, 10 December). Rows 1–5 and 16 have recorded revisions. For the rest, export dates and stats 3 place them before `3e4a38e`. All 16 are **legacy**.
- **The planner did not change.** Terra at `high` throughout the window (§3). The writer and the prompt versions did.
- **`quality/` is not only on another branch.** `docs/stories-to-vet/quality/` is on HEAD too. The branch `short-story-quality` (`871d244`) has an identical `docs/stories-to-vet/` tree and adds no story output. It differs from HEAD in 13 code, test and roadmap files and lacks `511a367`.
- **Existing outputs cannot answer the B1 question.** No output uses current settings. The plan files are not in the repository (ARCH 988). No pair of outputs shares a plan with a different first choice. A costed run list is in §7; it needs PM approval.

## 2. Inventory of complete short-route outputs

Cell rules: **unknown** means the output does not record it and the history does not show it. **Code window** means the model the code used at every checked revision that could have produced the file, and it is not a recorded fact. Exports carry no plan id or model field, and prompt ids appear only in failed-call rows (`scripts/export-story.ts` line 60), so every plan-id cell is unknown. Revisions are ancestors of HEAD.

| # | File | World | Plan: title; protagonist; tone (plan id) | Selected path (ending) | Git revision | Pack / genre | Planner (model, effort) | Writer (model, effort) | Prompt version | Current settings? (how decided) | Legacy / current |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `docs/stories-to-vet/1-holmes-solved.md` | Holmes | The Note in Blue Paper; Tom Varley; grim, second person (id unknown) | `search-alley` → `accuse-hester` (solved) | 3c0cb25 (ARCH 974) | none: no `packs/` at 3c0cb25 | Terra, high (ARCH 974; `planner.ts:126` at 3c0cb25) | Terra, high (`telling/write.ts:30` at 3c0cb25) | telling.chapter v4; story.plan v4; story.choices v3 (code at 3c0cb25) | No: Terra writer; generated before the story fixes at c1ccec5 (S 5–8) | legacy |
| 2 | `docs/stories-to-vet/2-holmes-wrong.md` | Holmes | The Watch in the Drawer; Ruth Ashby; dry and wary, third (id unknown) | `question-bell` → `accuse-finch` (wrong) | 3c0cb25 (ARCH 974) | as row 1 | as row 1 | as row 1 | as row 1 | No: as row 1 | legacy |
| 3 | `docs/stories-to-vet/3-holmes-escaped.md` | Holmes | The Missing Delivery Receipt; Agnes Pell; tense, third (id unknown) | `question-dock` → `wait` (escaped) | 3c0cb25 (ARCH 974) | as row 1 | as row 1 | as row 1 | as row 1 | No: as row 1 | legacy |
| 4 | `docs/stories-to-vet/4-austen-caught.md` | Pride and Prejudice | The Promise in the Writing Table; Kitty Brandon; warm, second (id unknown) | `examine-desk` → `search-luggage` (caught) | 3c0cb25 (ARCH 974) | as row 1 | as row 1 | as row 1 | as row 1 | No: as row 1 | legacy |
| 5 | `docs/stories-to-vet/5-austen-unproven.md` | Pride and Prejudice | The Letter on the Hall Table; Harriet Lowe; wry, third (id unknown) | `question-household` → `accuse-frances` (unproven) | 3c0cb25 (ARCH 974) | as row 1 | as row 1 | as row 1 | as row 1 | No: as row 1 | legacy |
| 6 | `docs/stories-to-vet/novel-first/1-holmes-hopeful.md` | Holmes | The Altered Order; Agnes Marlow; tense, third (id unknown) | `gresham-office` → `accuse-gresham` (hopeful) | unknown (exported in 2915835, 9 Dec) | unknown (mystery-type route) | unknown (code window: Terra, high) | unknown (code window: Terra, high) | unknown (before v10: stats 7) | No: before the v10 prose change (stats 7); writer in the Terra window | legacy |
| 7 | `docs/stories-to-vet/novel-first/2-austen-dark.md` | Pride and Prejudice | The Warning at Lucas Lodge; Catherine Harville; wry, third (id unknown) | `visit-school` → `name-pritchard` (dark) | unknown (exported in 2915835, 9 Dec) | unknown | unknown (code window: Terra, high) | unknown (code window: Terra, high) | unknown (before v10: stats 7) | No: as row 6 | legacy |
| 8 | `docs/stories-to-vet/novel-first/3-holmes-bittersweet.md` | Holmes | The Retraction; Thomas Penrose; dark, third (id unknown) | `visit-laundry` → `name-mordaunt` (bittersweet) | unknown (exported in 7be4de6, 9 Dec) | unknown | unknown (code window: Terra, high) | unknown (code window: Terra, high) | unknown (before v10: stats 7) | No: as row 6 | legacy |
| 9 | `docs/stories-to-vet/novel-first/4-austen-hopeful-by-jane.md` | Pride and Prejudice | The Paper at Meryton; Anne Collins; tense, third (id unknown) | `visit-jane` → `name-to-jane` (hopeful) | unknown (exported in bb19ced, 9 Dec) | unknown | unknown (code window: Terra, high) | unknown (code window: Terra, high) | unknown (before v10: stats 7) | No: as row 6 | legacy |
| 10 | `docs/stories-to-vet/s3/1-austen-alternating.md` | Pride and Prejudice | The Subscription at Hunsford; Harriet Lowe, with Elizabeth Bennet alternating; wry, third (id unknown) | `listen` → `name-collins` (hopeful) | unknown (exported in 499790a, 9 Dec) | unknown | unknown (code window: Terra, high) | unknown (code window: Terra, high) | unknown; it has a telling profile, which HEAD writes as telling.chapter v12 (`telling/prompt.ts:304–305`) | No: as row 6 | legacy |
| 11 | `docs/stories-to-vet/s3/2-holmes-narrator.md` | Holmes | The Scarlet Seam; Eliza Thorne; tense, third, told by Watson (id unknown) | `visit-mccarthy` → `accuse-mccarthy` (bittersweet) | unknown (exported in 499790a, 9 Dec) | unknown | unknown (code window: Terra, high) | unknown (code window: Terra, high) | unknown; telling profile (as row 10) | No: as row 6 | legacy |
| 12 | `docs/stories-to-vet/s3/3-austen-time-jumps.md` | Pride and Prejudice | The Promise in the Music Book; Kitty Brandon; warm, third, time jumps (id unknown) | `trust-lydia` → `tell-gardiner` (hopeful) | unknown (exported in 499790a, 9 Dec) | unknown | unknown (code window: Terra, high) | unknown (code window: Terra, high) | unknown; telling profile (as row 10) | No: as row 6 | legacy |
| 13 | `docs/stories-to-vet/quality/1-holmes-altered-order.md` | Holmes | The Altered Order; Agnes Marlow; tense, third (same plan and route as row 6; id unknown) | `gresham-office` → `accuse-gresham` (hopeful) | unknown (exported in 4d9ceff, 10 Dec) | unknown | unknown (code window: Terra, high) | unknown (code window: Terra, high) | telling.chapter v10 (quality/1 line 22) | No: "not verified by a live run at the landed settings" (quality/1 line 21; stats 3) | legacy |
| 14 | `docs/stories-to-vet/quality/2-austen-lucas-lodge.md` | Pride and Prejudice | The Warning at Lucas Lodge; Catherine Harville; wry, third (same plan and route as row 7; id unknown) | `visit-school` → `name-pritchard` (dark) | unknown (exported in 4d9ceff, 10 Dec) | unknown | unknown (code window: Terra, high) | unknown (code window: Terra, high) | telling.chapter v10 (quality/2 line 22) | No: as row 13 (quality/2 line 21) | legacy |
| 15 | `docs/stories-to-vet/quality/3-styles-red-envelope.md` | The Mysterious Affair at Styles | The Red Envelope at Styles; Clara Bell; tense, third (id unknown) | `open-portfolio` → `name-fenwick` (hopeful) | unknown (exported in 4d9ceff, 10 Dec) | unknown | unknown (code window: Terra, high) | unknown (code window: Terra, high) | telling.chapter v9 (quality/3 line 23) | No: "not verified by a live run at the landed settings" (quality/3 line 22) | legacy |
| 16 | `docs/stories-to-vet/quality/styles-before.md` | The Mysterious Affair at Styles | The Red Envelope at Styles; Clara Bell; tense, third (same plan and route as row 15; id unknown) | `open-portfolio` → `name-fenwick` (hopeful) | 833d0bf (line 3 of the file) | unknown | Terra, high (`planner.ts:190` and `providers.ts:105` at 833d0bf) | Terra, high (`telling/write.ts:40` at 833d0bf: `roleChoice("prose","high")`) | telling.chapter v8 (`telling/prompt.ts:174` at 833d0bf) | No: Terra writer; the baseline for row 15 | legacy |

Pairs: rows 6 and 13 share plan and route; rows 7 and 14 share plan and route; rows 16 and 15 share plan and route. None of the pairs differs at any choice.

**Excluded from the short inventory:**
- `docs/stories-to-vet/long/1-holmes-medium.md`: a complete medium story, 10 chapters, about 17,099 words, telling $0.712 over 124 calls (H). Not short.
- `docs/stories-to-vet/long/2-novel-pride-first-8.md`: the first 8 of 20 chapters of a novel, stopped (H). Not complete.
- Not route outputs: `fixtures/stories/*.ts` are fixture plans, and `scripts/play.ts` uses one by default (lines 9, 34). `eval/prose-bench/` runs are scene-level, 5 scenes by 2 chapters (`eval/prose-bench/verdict-2026-12-09.md` line 3). `eval/stress/` and `eval/golden/` are check sets (`eval/prompt-audit/2026-12-10.md` line 18). `quality/judge.md` and `quality/stats.md` are measurements, not routes.

**Identity of stale file names.** `stats.md` (lines 9–34) uses old names that map to current paths by slug and title: `11-holmes-solved.md` = row 1; `12-holmes-wrong.md` = row 2; `13-holmes-escaped.md` = row 3; `14-austen-caught.md` = row 4; `15-austen-unproven.md` = row 5; `21-holmes-hopeful.md` = row 6; `22-austen-dark.md` = row 7; `23-holmes-bittersweet.md` = row 8; `24-austen-hopeful-by-jane.md` = row 9; `31-austen-alternating.md` = row 10; `32-holmes-narrator.md` = row 11; `33-austen-time-jumps.md` = row 12. Its after-set `1-…`, `2-…` and `3-styles-…` are rows 13, 14 and 15.

## 3. Settings by revision, and the test for "current"

| Revision (date) | Planner (strong role) | Writer (prose role) | telling.chapter | Source |
|---|---|---|---|---|
| 3c0cb25 (9 Dec) | Terra, high, hard-coded (`planner.ts:126`) | Terra, high, hard-coded (`telling/write.ts:30`) | v4 (`telling/prompt.ts:153`) | legacy 1–5 (ARCH 974; S 5–8) |
| c1ccec5 (9 Dec) | Terra, high (`planner.ts:141`) | Terra, high (`telling/write.ts:30`) | v4 | the story fixes that legacy 1–5 predate (S 5–8) |
| 833d0bf (10 Dec) | `roleChoice("strong","high")`; `SITE_MODELS.strong` Terra (`providers.ts:105`) | `roleChoice("prose","high")` (`telling/write.ts:40`); `SITE_MODELS.prose` Terra (`providers.ts:105`) | v8 (`telling/prompt.ts:174`) | styles-before (H line 3) |
| d2a05ee (10 Dec) | as 833d0bf | as 833d0bf | v11 (`telling/prompt.ts:198`) | prose-quality landing (commit message) |
| 9588627 (10 Dec) | as 833d0bf | as 833d0bf | v11 | landed ranges, chapter 1,200–1,600, final 1,400–1,800; "chapter v11" (commit message; stats 3) |
| 3e4a38e (10 Dec) | Terra, high (`SITE_EFFORTS.strong` = high, `providers.ts:128`) | **Luna, xhigh**: `SITE_MODELS.prose` = gpt-6-luna (`providers.ts:126`); the first revision with it (`git log -S`) | v11 (v12 for a telling profile, `telling/prompt.ts:304–305`) | the change this note tests against |
| HEAD 07120ee (16 Dec) | Terra, high (`providers.ts:126–128`; `planner.ts:449`) | Luna, xhigh (`providers.ts:126–128`; `telling/write.ts:92`) | v12 for a telling profile, else v11 (`telling/prompt.ts:304–306`) | current |

**Test used.** An output is **current** only if it has all of: Luna writer at xhigh; telling.chapter v11, or v12 for a telling profile; the landed word ranges (`packs/genre/mystery@2/pack.json:248`, and the same in `mystery@1`). None of the 16 has the Luna writer, so none is current. The other criteria point the same way. The writer change alone decides it.

**Basis for the unknown rows.** I did not verify each run's revision because none is recorded. The exports were made on 9–10 December (§2), and stats 3 places the quality runs before `9588627`, which is an ancestor of `3e4a38e`. On every checked revision before `3e4a38e` the writer was Terra. These rows are therefore legacy on the writer criterion alone, and I did not assign them a model beyond the code window.

**Settings that are not in the code path.** `roleChoice` uses the site table and ignores `LLM_PRIMARY_*` variables (`providers.ts:137–140`). A reader's own key changes the model (`scopedChoice`). Neither is recorded in an export.

Pack and genre: packs first appear after 3c0cb25 (`git ls-tree` at 3c0cb25 lists none). The prompts of the pre-pack mystery "keep the versions they were frozen at" (`src/story/prompt-version.ts` lines 7–8). HEAD has `packs/genre/mystery@1`, `mystery@2` and `romance@2`.

## 4. Costs and counts (from the headers; nothing re-derived)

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

Telling costs are sums of the story's `model_call` rows (`scripts/export-story.ts` lines 28, 58). They cover writing, choices, checks and titles, and include the 5 chapters written ahead and never read. The Plan and Total rows for rows 1–5 are not emitted by `export-story.ts`; they were added by hand, so they are cited as recorded. All costs are legacy-writer costs. ARCH 984 records $1.49 for its five runs, including one discarded plan.

## 5. Review protocol: route matrix and rubric (blank)

Fill one row per route. Use **pass**, **fail** or **unknown**. Unknown is a result, not a pass. The blind reader sees chapter text only, without the plan, choice ids or file name.

Criteria (card step 3):
- **C1** Opening stakes are comprehensible.
- **C2** Choices reference people the reader already knows.
- **C3** The changed action has an observable consequence.
- **C4** Names, amounts and viewpoint stay coherent.
- **C5** No leak or rating breach.
- **C6** The ending resolves the central question once.
- **Blind reader:** Q1 "What did your choice change?" Q2 "Where would you have stopped?" Record any dissent in the reader's words.

| Route (file or run id) | Plan: world, tone, person | Path (action ids) | C1 | C2 | C3 | C4 | C5 | C6 | Blind Q1 | Blind Q2 | Dissent | Result | Blocks title? (yes if C5 fails, a path breaks, or the ending is missing) |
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

## 6. PM must choose

1. **Pilot worlds.** Nothing in the repository defines them; "pilot" appears only in `plan/roadmap/`. `curation/` holds two world files, `the-adventures-of-sherlock-holmes.json` and `pride-and-prejudice.json`, and none for Styles. Likely pilots: Holmes and Pride and Prejudice. Styles has only the baseline pair (rows 15–16).
2. **Two approved plans per pilot world, one per tone where available.** No output records an approval. Candidates, by the recorded tone:
   - Holmes: grim (row 1); dry and wary (row 2); tense (rows 3, 6, 13); dark, bittersweet ending (row 8).
   - Pride and Prejudice: warm (rows 4, 12); wry (rows 5, 7, 10, 14); tense (row 9).
   Each candidate has one recorded route. The plan files are not in the repository (ARCH 988).
3. **Two paths that differ at the first meaningful choice, with plan and settings fixed.** The existing outputs give one path per plan. The three repeated plans are the same route each time. So path comparison needs new runs. The first meaningful choice is the first offer after chapter 1; for example, row 1 chose `search-alley`, and its notes name the unchosen `question-pike` (`1-holmes-solved.md` line 24).
4. **Whether to approve a paid run** (§7). The estimate is $1.82–$2.67; the proposed cap is $3.00. The operator confirms the budget before any live trial (`plan/roadmap/README.md` line 15).
5. **Whether B1 waits.** Under the current evidence it does: no current-setting output exists, and no route pair differs at the first choice.

## 7. Costed, capped run list (not approved; do not run)

**Estimate, and what it rests on.**
- *Planning, per plan.* Legacy plan costs $0.044–$0.078 (§4). The `plan-story` header says about $0.03–$0.08 (`scripts/plan-story.ts` line 2). The reservation ceiling for one short plan is about $0.66, hand-evaluated from source constants (not executed): COST.plan = 2 × Terra(120,000 in, 24,000 out) + 4 × Luna(60,000 in, 24,000 out) = 2 × $0.270 + 4 × $0.0195 = $0.618 (`service.ts:172`; caps at `planner.ts:410–412`, `leaks.ts:132–134`; rates at `prices.ts:43, 52`); FIXED_FACTS_USD = 2 × 2 × Luna(60,000 in, 6,000 out) = $0.042 (`checks/invariants.ts:22–25`); planReserve("short") = $0.660 (`service.ts:187`). The ceiling assumes no `LLM_FALLBACK` provider; a configured one adds its own ceiling.
- *Writing, per run* (8 chapter writes: 3 read, 5 ahead). Legacy telling costs run $0.212–$0.294 (§4). `play` says about $0.25 a story (`scripts/play.ts` line 2). These are Terra-writer costs. The current Luna-writer cost is unmeasured. I did not evaluate the chapter-level COST ceilings (`service.ts:162–177`), which need scene counts, attempt counts and check caps.

**Preconditions (operator).** Local database at `postgres://eoo:eoo@localhost:54391/eoo` (`src/db/local-only.ts` line 15), seeded with the world rows (`scripts/play.ts` lines 32–33; `scripts/plan-story.ts` lines 35–36). `OPENAI_API_KEY` set (`src/llm/providers.ts` line 92). One checkout for every run, and its commit recorded. Plan files and exports go outside git: "No private manuscripts or full reader stories in git" (card step 2).

**Step 1: plans (4 calls, 2 worlds × 2 tones).**
```
npm run plan-story -- --world "The Adventures of Sherlock Holmes" --name "<protagonist>" --about "<one line>" --tone <tone> --person third --mode close --out <outside-git>/holmes-<tone>.json
```
Flags, checked against source: `--world` and `--name` are required (`plan-story.ts` line 31). `--about`, `--tone` (default `tense`) and `--person` (default `third`) at lines 22–24. `--mode` must be one of `TELLING_MODES` (lines 38–39), which are `close`, `alternating`, `narrator` and `time-jumps` (`src/story/plan-parts.ts` line 82). `--tone` is free text up to 60 characters and `--person` is `second` or `third` (`src/story/state.ts` lines 55–56). `--canon` is optional (line 26). `--out` writes `{settings, plan}` (line 53). Leave `--length` out: short is the default, and only `medium` or `novel` are accepted (lines 40–41). A rejected plan prints its problems, writes no file (lines 47–50), and still costs money. Record the printed routes (lines 51–52): they give the action ids. Repeat with `--world "Pride and Prejudice"` for the Pride and Prejudice plans.

**Step 2: paths (8 calls, two per plan).**
```
npm run play -- --plan <outside-git>/holmes-<tone>.json --world "The Adventures of Sherlock Holmes" --choose <action1>,<action2>
```
Path B uses the same plan file and checkout, with a different `action1`. Flags, checked: `--plan`, `--world`, `--choose`, `--stop-at` (`scripts/play.ts` lines 19–24). `--choose` takes one id per offered choice. A wrong id silently takes the first offer (lines 64–66). Too few ids fails the run on `ask.question`, because `ask` is null when `--choose` is given (lines 29, 64–66). Without `--plan` the run uses the settlement fixture (lines 9, 34). The total prints at the end (line 82).

**Step 3 (optional): exports, no model calls.**
```
npm run export-story -- --story <Story ID> --out <outside-git>/<name>.md --heading "<Story n of m · World>"
```
Flags (`scripts/export-story.ts` lines 3, 16–17). An unfinished story needs `--partial` (line 24). Do not write exports into `docs/` in git without owner approval.

**Estimate and cap.**

| Item | Count | Estimate each | Subtotal |
|---|---|---|---|
| Plans | 4 | $0.03–$0.08 | $0.12–$0.32 |
| Path runs | 8 | $0.212–$0.294 | $1.70–$2.35 |
| **Total estimate** | | | **$1.82–$2.67** |

**Proposed cap: $3.00 in total**, including rejected plans. Stop and report if the running total passes $2.50, or if any single run prints more than $0.50 (about 1.7 times the highest legacy total, $0.296, row 5). Alternative: if the owner's local database still holds the five legacy plans, a read-only plan export would save four planning calls (about $0.2). That export needs code this card does not write.

## 8. Decision rules (copied from the card)

From card Q1, step 4: "Report failures by recurrence, not favourite phrasing. A safety leak, broken path or missing ending blocks that title. For repeated craft failures open one narrow follow-up: failing pair, suspected stage, one proposed change, matched rerun and unchanged routes to protect. Require human comparison before promotion. No model swap from a historical benchmark."

From card Q1, "Done": "If none qualify, B1 is blocked."

Status: ready for PM selection; titles cleared to enter B1: none yet.

## 9. Open items and gaps

- Not recorded anywhere in the repository: run revision, pack id, plan id, and each run's model and prompt version. The local `model_call` rows would show them. Reading them needs the owner's database, so it was not done here.
- Chapter-level COST ceilings not evaluated (§7).
- Pilot worlds, approved plans and the paid run are PM decisions.
- The search for the first Luna writer (`git log -S`) covered the history reachable from HEAD, not other branches.
