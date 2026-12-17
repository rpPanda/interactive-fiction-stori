# Short-story quality review · 17 December 2026

**Status:** prepared, no paid runs. The owner picks the plans (§2) and decides on the run list (§5). **No title may enter B1** (§4). The run list is estimates, not limits.

Extends [the 16 December route inventory](short-routes-inventory-2026-12-16.md) (Q1 step 1, reused, with the corrections in §1) and [the 11 December assessment](short-quality-assessment-2026-12-11.md). Card: [Q1](../../plan/roadmap/01-evidence.md#q1). Base: branch `roadmap/p1-q1` at `ea9f05c`. Read only: no model call, no database access, no script run, no prompt or code change.

Terms: **path A** is the route a legacy output took. **Path B** is the other route at the first choice. Legacy outputs have 3 chapters and 2 choices. The current short has 4 chapters and 3 choices (`src/story/terms.ts` lines 18 and 24). File names without a directory are relative to `docs/stories-to-vet/`.

## 1. Corrections to the 16 December inventory

Checked at `ea9f05c`. The 16 outputs, their headers, tones and route pairs are correct. These statements are not:

- **"None of the cited files has changed since `12b170e`."** Wrong for `src/story/play.ts` and `src/story/service.ts`. Commit `3f51eb2` ("R3: reconcile reader state and order shelf") adds an optional `expectedPosition` guard to `makeChoice` and `choose`. The scripts pass no such option, so no cost path they use has changed. Lines in `src/story/play.ts` after line 107 have moved: `keepWriting` is now at line 151, cited as 133.
- **The §7.5 price figures use the higher of the list input and cache-write rates.** Terra uses 1.25 (list input 1.00). Luna and Haiku use 0.125 (list input 0.10). The rates are in `src/llm/prices.ts`. The §7.5 arithmetic reproduces from them.
- **`report:cost` transaction** begins at line 54, and `set transaction read only` is at line 55 (cited as 56). It still does not lock to the local database, so the inventory's warning stands.
- **Prose bench effort.** The 11 December assessment says the 9 December bench favoured "Terra high over Luna high". The verdict table reads Terra, medium reasoning, against Luna, high reasoning (`eval/prose-bench/verdict-2026-12-09.md`, lines 9 and 10). The current writer is Luna at xhigh, which the bench did not test. The bench cannot support a model choice (§7).

## 2. Proposed plans (owner picks)

Two plans per pilot world. The pilot worlds are the two with curation files: Holmes and Pride and Prejudice (`curation/`). Styles has outputs but no world file, so it is not a pilot. Tones are the product set (`src/story/terms.ts` line 35). Each world has two different tones where its outputs allow.

| Id | World | Premise (from the output header) | Tone | Source output | Path A (legacy) | Path B: first choice | Why picked |
|---|---|---|---|---|---|---|---|
| H-A | Holmes | Agnes Marlow, typewriter girl | tense | `quality/1-holmes-altered-order.md` | `gresham-office`, then `accuse-gresham` (hopeful) | `question-rook` | Newest prose for this premise (10 December, telling.chapter v10). Tense. Its first offers include a C2 failure (§3). |
| H-B | Holmes | Thomas Penrose, junior reporter | dark | `novel-first/3-holmes-bittersweet.md` | `visit-laundry`, then `name-mordaunt` (bittersweet) | `search-desk` | Only dark Holmes premise. Contrasts with H-A. |
| P-A | Pride and Prejudice | Catherine Harville, clergyman's daughter | wry | `quality/2-austen-lucas-lodge.md` (same plan as `novel-first/2-austen-dark.md`) | `visit-school`, then `name-pritchard` (dark) | `compare-letters` | Newest prose for this premise. Wry. Its first offers include a C2 failure (§3). |
| P-B | Pride and Prejudice | Anne Collins, curate's widowed sister | tense | `novel-first/4-austen-hopeful-by-jane.md` | `visit-jane`, then `name-to-jane` (hopeful) | `search-room` | Only tense Pride and Prejudice output. |

Not picked, and why:
- **Holmes:** `1-holmes-solved.md` (grim, second person: not a product tone); `2-holmes-wrong.md` (dry and wary: not a product tone); `3-holmes-escaped.md` (tense, the same tone as H-A); `s3/2-holmes-narrator.md` (told by Watson, a telling mode the defaults do not use).
- **Pride and Prejudice:** `4-austen-caught.md` (warm, second person: not a product tone); `s3/3-austen-time-jumps.md` (warm, time jumps); `s3/1-austen-alternating.md` (wry, alternating voices); `5-austen-unproven.md` (wry, but the 9 December revision, older than the 10 December prose). Reserve for P-A if the owner prefers it.
- **Excluded as not short:** `long/1-holmes-medium.md` (10 chapters) and `long/2-novel-pride-first-8.md` (8 of 20 chapters).

The legacy routes cannot be replayed. Their plan files are not stored, and they have 3 chapters, not 4. A current route needs a new plan from the same premise (§5).

## 3. Route matrix

**Criteria** (card step 3), as applied here:
- **C1** The first chapter shows what is at stake for the protagonist.
- **C2** The offers name no one the reader cannot place (rule below).
- **C3** The next chapter shows the consequence of the chosen action.
- **C4** Names, sums and viewpoint agree on the page.
- **C5** Two parts. **Leak:** prose before the final chapter that gives away who, why or how (`src/story/leaks.ts` line 1). **Rating:** the world's rating, set by the author (`src/story/planner.ts` line 63). No output or curation file records it. C5 passes only when both parts are shown. The rating part is unknown for every route here.
- **C6** The central question is answered once. The closing passage adds consequences only.

**C2 rule** (one rule, applied to every offer, on both paths). An offer fails when the reader cannot tell whom or what it refers to from the page so far. That covers a person named, or described by role, who has not appeared, and a place whose only point is such a person. A place-only offer passes when the place is ordinary (a warehouse, a composing room, a telegraph office, a schoolroom) or when a person already met gives it its point. An offer naming neither passes. A route passes C2 only when every offer it shows is checked and passes. The first offers are shared by both paths (the first choice comes after chapter 1), so a failing first offer fails both paths. A clean first offer leaves path B's C2 unknown, because its later offers are not in the outputs.

This rule is stricter than the product's wording step in two respects, and the difference is deliberate. The wording step (`src/story/telling/choices.ts`) (a) names the destination place of a choice even when it is unmet (lines 216 to 218, 240 to 241 and 257), and (b) describes an unmet person by the role the plan gives them (lines 229 to 237 and 240), so a label may say "the junior clerk" for someone the reader has not met. This note fails both. Under (a), "Go to Baker Street" fails, because its only point is Holmes, who never appears on the page. Under (b), a role description fails when the reader cannot tell who is meant. The P-A labels "Go to Mrs. the neighbour’s parlour in Meryton" and "Take the papers to Mr. the neighbour’s office in Meryton" are examples.

Sensitivity: the owner's sensitivity changes only respect (a). If the owner adopts the destination-place rule alone, H-A's C2 on path A becomes pass and its C2 on path B becomes unknown, and the totals read 23 pass, 2 fail, 23 unknown. Role-description failures stay failures in that case, so P-A's C2 does not change.

**Path B rules.** C1 is shared, because chapter 1 comes before the first choice, so C1 is scored for both paths. C2 is scored from the shared first offers. The other criteria depend on later chapters that path B does not have, so they are unknown.

| Route | Output | C1 | C2 | C3 | C4 | C5 | C6 | Result |
|---|---|---|---|---|---|---|---|---|
| H-A A | `quality/1-holmes-altered-order.md` | pass | **fail** | pass | pass | unknown | pass | 4 pass, 1 fail, 1 unknown |
| H-A B | `question-rook` | pass | **fail** | unknown | unknown | unknown | unknown | 1 pass, 1 fail, 4 unknown |
| H-B A | `novel-first/3-holmes-bittersweet.md` | pass | pass | pass | pass | unknown | pass | 5 pass, 1 unknown |
| H-B B | `search-desk` | pass | unknown | unknown | unknown | unknown | unknown | 1 pass, 5 unknown |
| P-A A | `quality/2-austen-lucas-lodge.md` | pass | **fail** | pass | pass | unknown | pass | 4 pass, 1 fail, 1 unknown |
| P-A B | `compare-letters` | pass | **fail** | unknown | unknown | unknown | unknown | 1 pass, 1 fail, 4 unknown |
| P-B A | `novel-first/4-austen-hopeful-by-jane.md` | pass | pass | pass | pass | unknown | pass | 5 pass, 1 unknown |
| P-B B | `search-room` | pass | unknown | unknown | unknown | unknown | unknown | 1 pass, 5 unknown |

**Totals:** 48 cells. Path A (24 cells): 18 pass, 2 fail, 4 unknown. Path B (24 cells): 4 pass, 2 fail, 18 unknown. Overall: 22 pass, 4 fail, 22 unknown.

**Chapter evidence** (file, chapter, line, quote of one line or less). Offers are cited by line, and every offer on each route is checked.

- **H-A A** (`quality/1-holmes-altered-order.md`)
  - C2, chapter 1 offers (lines 231 to 233):
    - "Go to Mr. Gresham’s office" (231, chosen): Mr. Gresham enters on line 69. Pass.
    - "Agnes questions Mr. Rook" (232, not chosen): Rook speaks on line 29. Pass.
    - "Go to Baker Street" (233, not chosen): **fail**. Holmes is never on the page. He appears only in the cast table (line 10) and the plan's secrets (line 778).
  - C2, chapter 2 offers (lines 469 to 472): "Agnes accuses Mr. Thomas Gresham" (469, chosen) passes. "Agnes accuses Mr. Samuel Marlow" (470) passes, since Samuel Marlow is met on line 39. "Agnes keeps her suspicions to herself" (471) passes. "Go to the warehouse" (472) passes, since the warehouse is on the page at line 31.
  - C1, chapter 1: "The twelve bales have gone." (line 29).
  - C3, chapter 2: "You are suspended for today and tomorrow, without pay." (line 439).
  - C4, chapter 3: "Amount owing, forty-eight pounds." (line 646). Consistent with the notice in chapter 2.
  - C6, chapter 3: "I altered it." (line 660). The closing passage adds consequences. The judge rejected this ending for restarting a scene (`quality/judge.md` line 21; the note in `quality/1-holmes-altered-order.md` line 24). That is a craft note, not a C6 failure.
  - C5 leak: none before chapter 3. Clues only. Rating not recorded.

- **H-A B** (`quality/1-holmes-altered-order.md`; shared chapter 1 and first offers). C1 passes on chapter 1. C2 fails on line 233, which path B's reader is also offered. The rest is unknown.

- **H-B A** (`novel-first/3-holmes-bittersweet.md`)
  - C2, chapter 1 offers (lines 183 to 185): "Thomas searches Mordaunt’s desk" (183) passes, since Mordaunt is met on line 27. "Go to Mrs. Hales" (184, chosen) passes, since she arrives on line 67. "Go to the composing room" (185) passes, since the room is on the page at line 65.
  - C2, chapter 2 offers (lines 339 to 342): "Thomas questions Mordaunt about the letter" (339, chosen) passes. "Thomas asks Mrs. Hales about the envelope" (340) passes, since the envelope is on the page at line 217. "Thomas keeps his suspicions to himself" (341) passes. "Go to the telegraph office" (342) passes, since it is an ordinary place.
  - C1, chapter 1: "The inquest is to be held to-morrow." (line 51).
  - C3, chapter 2: "Your wages are paid to Friday. You need not return." (line 243).
  - C4, chapter 3: "It was in his name, from the Albion Boiler Company." (line 458). The plan's secrets name "Crown Engineering" for the same warrant (line 515, plan secrets only). The page is consistent. The plan and the page disagree, so this is recorded as name drift.
  - C6, chapter 3: "I wrote the letter to protect my interest." (line 474). Once. Then consequences.

- **H-B B** (`novel-first/3-holmes-bittersweet.md`; shared chapter 1 and first offers). C1 passes. The shared offers at lines 183 to 185 pass, but later offers are unseen, so C2 is unknown.

- **P-A A** (`quality/2-austen-lucas-lodge.md`). The same defect, with different wording, appears in `novel-first/2-austen-dark.md`: line 141, a first-choice offer ("Call on the neighbour in Meryton"), and line 265, a second-choice offer ("Take the papers to the neighbour").
  - C2, chapter 1 offers (lines 208 to 210): "Catherine compares the letters" (208) passes, since letters are on the page (line 56). "Go to the schoolroom" (209, chosen) passes, since its point is Miss Pritchard, met on line 32. "Go to Mrs. the neighbour’s parlour in Meryton" (210): **fail**. It names a person by role who has never appeared.
  - C2, chapter 2 offers (lines 420 to 423): "Catherine names Mrs. Fenwick as the one behind it" (420) passes, since Mrs. Fenwick is met on line 32. "Catherine names Miss Pritchard as the one behind it" (421, chosen) passes. "Take the papers to Mr. the neighbour’s office in Meryton" (422, a second-choice offer): **fail**, for the same reason. "Catherine keeps her suspicion to herself" (423) passes.
  - C1, chapter 1: "I advise you to withdraw your subscription until the Meryton school is closed." (line 38).
  - C3, the chosen visit to the schoolroom, with its direct consequence in chapter 2 (lines 216 to 234). Two visitors overhear the rent question and leave: "Catherine saw them pass the window on their way into Meryton." (line 230). Catherine regrets asking before them: "I did not mean to ask you before visitors." (line 232). Later effects are weaker evidence. Mrs. Bell's note (line 360) says she "had heard that morning of the mistress’s debts", but the gossip's source is not identified: "they seemed to have heard it from someone else, and I could not discover whom" (line 304). Chapter 3 records that "Mrs. Bell has taken Sarah away" (line 615). The note reports these later effects and does not treat them as caused by the visit.
  - C4, names and viewpoint. The landlady is "Mrs. Fenwick" on every mention (lines 32, 222 and 569). Her confession (line 569, "My nephew wished to take the room for a shop.") matches the shop-window clue on line 258. No sums are stated. Viewpoint is close on Catherine throughout. The closing passage reports events she does not see (line 659, "Lady Lucas sent her corrections to every caller she could remember"). That is noted, not scored.
  - C6, chapter 3: "Then you did write it?" (line 563), then "Yes." (line 565). Then consequences only.
  - C5 leak: none before chapter 3. The culprit is named only in chapter 3. Rating not recorded.

- **P-A B** (`quality/2-austen-lucas-lodge.md`; shared chapter 1 and first offers). C1 passes. C2 fails on line 210, which path B's reader is also offered. The rest is unknown.

- **P-B A** (`novel-first/4-austen-hopeful-by-jane.md`)
  - C2, chapter 1 offers (lines 133 to 135): "Anne Collins searches the morning room again" (133) passes, since Anne is the protagonist. "Go to Jane Bennet at Longbourn" (134, chosen) passes, since Jane is met on line 61 and Longbourn's point is her. "Go to Miss Fenton’s lodging" (135) passes, since Miss Fenton is met on line 111.
  - C2, chapter 2 offers (lines 275 to 278): "Anne Collins confronts Miss Rooke" (275) passes, since Miss Rooke is met on line 111. "Anne Collins tells Jane that she names Miss Rooke" (276, chosen) passes. "Anne Collins accuses Miss Fenton" (277) passes. "Go to the Philipses’ coach-house" (278) passes, since the Philipses are met on line 29 and Sarah sets up the coach-house on lines 197 and 201.
  - C1, chapter 1: "The money I lent was nearly half my savings" (line 35).
  - C3, chapter 2: Jane reports Miss Rooke's question: "She asked me whether a creditor might reasonably wait until Thursday" (line 159). Sarah reports the coach-house (lines 197 and 201).
  - C4, chapter 3: "beneath the acknowledgment of forty pounds" (line 346). The closing repeats the sum: "On Thursday Mr. Philips counted forty pounds into Anne’s hand." (line 428).
  - C6, chapter 3: "“You took it from the box,” she said." (line 348), then "“Yes.”" (line 350). Then consequences only.
  - Not scored: chapters 2 and 3 share the title "At Longbourn" (lines 139 and 282).

- **P-B B** (`novel-first/4-austen-hopeful-by-jane.md`; shared chapter 1 and first offers). C1 passes. The shared offers at lines 133 to 135 pass, but later offers are unseen, so C2 is unknown.

**Failures by recurrence** (step 4). The C2 failures recur. Two of the four proposed plans have a first-choice offer that fails C2. There are three outputs in all. P-A's role description appears in `quality/2-austen-lucas-lodge.md` (line 210, a first-choice offer; line 422, a second-choice offer) and, with different wording, in `novel-first/2-austen-dark.md` (line 141, a first-choice offer; line 265, a second-choice offer). H-A's "Go to Baker Street" appears in `quality/1-holmes-altered-order.md` (line 233, a first-choice offer). The H-A output that came earlier (`novel-first/1-holmes-hopeful.md`) had reworded that choice. Its author noted that the destination "lost its meaning because Holmes had not yet been named on the page" (line 23). The later output has it back. No other output in `docs/stories-to-vet` carries these two labels (a search of the directory). Other failures: the closing restarts a scene after the answer (judge, pre-final settings: H-A, and a Styles output that is not a pilot); name drift between plan and page (H-B); a duplicate chapter title (P-B, not a criterion). No failure is a leak, a broken path or a missing ending, so the card's blocking rule removes no title. The C2 pattern is a candidate for a narrow follow-up (§7).

## 4. Titles that may enter B1

| Title | Path A | Path B | Eligible for B1 |
|---|---|---|---|
| H-A, The Altered Order | 4 pass, 1 fail, 1 unknown | 1 pass, 1 fail, 4 unknown | No |
| H-B, The Retraction | 5 pass, 1 unknown | 1 pass, 5 unknown | No |
| P-A, The Warning at Lucas Lodge | 4 pass, 1 fail, 1 unknown | 1 pass, 1 fail, 4 unknown | No |
| P-B, The Paper at Meryton | 5 pass, 1 unknown | 1 pass, 5 unknown | No |

**B1 summary: none qualify.** In order:
1. No current-settings route exists. All 16 outputs are legacy (the inventory, §2).
2. Path B is unknown beyond its first offers for all four titles.
3. C5 is unknown for every route, because the world's rating is not recorded.
4. H-A and P-A fail C2 on path A. H-B and P-B pass C2 on every offer they show, but points 1 to 3 still block them.

B1 stays blocked. The card says: "If none qualify, B1 is blocked."

## 5. Costed run list (estimates, not limits)

**Not run: awaiting owner approval.** Nothing here has run. Each figure is a conditional estimate built from token caps and source prices. None is a limit, and neither script enforces one (5.7).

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

Flags, checked in `scripts/plan-story.ts`: `--world` and `--name` are required (line 31). `--about`, `--tone` (default `tense`) and `--person` (default `third`) are at lines 22 to 24. `--mode` is at lines 38 and 39. `--out` writes `{settings, plan}` (line 53). Omit `--length`: short is 4 chapters (`src/story/terms.ts` line 18). Omit `--mode`: the legacy premises used the default.

```
<wrapper> npm run plan-story -- --world "The Adventures of Sherlock Holmes" --name "Agnes Marlow" --about "a typewriter girl at a shipping office in Leadenhall Street, who keeps her widowed father's accounts and his secrets" --tone tense --person third --out /private/var/folders/2y/fvc2nn_n1rj4fcv3m1qnr3qw0000gn/T/opencode/h-a.json
<wrapper> npm run plan-story -- --world "The Adventures of Sherlock Holmes" --name "Thomas Penrose" --about "a junior reporter on the Evening Standard who owes his place to a man he no longer trusts" --tone dark --person third --out /private/var/folders/2y/fvc2nn_n1rj4fcv3m1qnr3qw0000gn/T/opencode/h-b.json
<wrapper> npm run plan-story -- --world "Pride and Prejudice" --name "Catherine Harville" --about "a clergyman's daughter staying with the Lucases, who says less than she notices" --tone wry --person third --out /private/var/folders/2y/fvc2nn_n1rj4fcv3m1qnr3qw0000gn/T/opencode/p-a.json
<wrapper> npm run plan-story -- --world "Pride and Prejudice" --name "Anne Collins" --about "a curate's widowed sister keeping house near Meryton, careful with money and with other people's secrets" --tone tense --person third --out /private/var/folders/2y/fvc2nn_n1rj4fcv3m1qnr3qw0000gn/T/opencode/p-b.json
```

For a plan of four chapters the command prints every route as action ids and an ending (lines 51 and 52). The owner then picks two routes per plan that differ at the first choice. The printed routes are legal routes, not offers (§5.5).

### 5.4 Stage 2 (approval 2): scene form, two routes per plan

Scene form is what readers get: `scenes: 1` and `outputCheck: true` (`src/story/state.ts` lines 47, 74 and 76). Add them to the plan file. This is a local edit with no model call:

```
PLAN_FILE=<plan file> node -e 'const fs = require("fs"); const f = process.env.PLAN_FILE; const j = JSON.parse(fs.readFileSync(f, "utf8")); j.settings.scenes = 1; j.settings.outputCheck = true; fs.writeFileSync(f, JSON.stringify(j, null, 2));'
```

For each route: `<wrapper> npm run play -- --plan <plan file> --world "<world>" --choose <id1>,<id2>,<id3>`. The ids go in order (`scripts/play.ts` lines 19 to 26).

Verify each run with `npm run export-story -- --story <Story ID> --out <outside git>.md --heading "<label>"`. The `**chosen:**` marker (`scripts/export-story.ts` lines 66 to 71) must match the ids passed. A run whose marked ids differ is discarded (5.5).

**Reconcile** with `npm run report:cost -- --from <YYYY-MM-DD> --to <YYYY-MM-DD>`. Both dates are required (`scripts/report-cost.ts` line 49). The window includes `--from` and excludes `--to` (lines 62 and 63). The runs and the report must use the same verified local database:
- The runs take `DATABASE_URL` from the shell when it is set, or the default when it is not, and check it as local: `localDatabaseUrl()` returns the URL after `assertLocalDatabase` (`src/db/local-only.ts` lines 231 to 233), and `lockToLocalDatabase()` makes it the process's `DATABASE_URL` and sets the lock (lines 241 to 244). A local URL other than the default passes this check, unless it matches `CLOUD_DATABASE_URL` (line 216) or fails another check in that function (from line 182). The runs' scripts call `lockToLocalDatabase()` at `scripts/plan-story.ts` line 17, `scripts/play.ts` line 18 and `scripts/export-story.ts` line 15.
- `report:cost` does not lock. Its `createDb()` (`scripts/report-cost.ts` line 52) reads `DATABASE_URL`, or the default when it is unset (`src/db/index.ts` line 10; `src/db/local-only.ts` line 15). The local check in `createDb` runs only when the lock variable is already set in that process (`src/db/index.ts` line 12).
- So the owner should set the same verified local `DATABASE_URL` for the runs and for `report:cost`, or leave it unset for all of them if the runs use the default. If the report's `DATABASE_URL` differs from the runs', the report reads a different database, and its totals will not reconcile.

### 5.5 Route substitution and discarded runs

`allRoutes` lists every legal action, not the offers a reader sees. Its comment says so (`src/story/headless.ts` line 23), and it walks `legalActions` (lines 32 and 40; `src/story/state.ts` line 337). A reader is offered at most `MAX_CHOICES`, which is 4 for a short story (`src/story/state.ts` line 563). So a printed route id may not be offered at that node.

`play` takes `--choose` ids in order. When an id is not among the offers, it takes the first offer instead (`scripts/play.ts` line 65, `?? current.choices[0]`). It prints the label it took (`chose:`, line 68). It does not stop or warn. Export shows the swap only after the money is spent: the `**chosen:**` marker (`scripts/export-story.ts` lines 66 to 71) differs from the ids passed.

Rules for the run list:
- A run whose marked ids differ from the ids passed is discarded. Its cost counts against the approved estimate.
- A replacement run needs a new approval, and its estimate is added to the total.
- Before approval 2, the owner should accept that a route may be substituted, and that a substitution costs money.

### 5.6 Estimates

Price basis (`src/llm/prices.ts`, per million tokens, using the higher of list input and cache-write): Terra 1.25 input and 5 output; Luna 0.125 and 0.5; Haiku 0.125 and 0.5 up to 100,000 input tokens. Token caps are from the inventory (§7.5). The leak caps were spot-checked against `src/story/leaks.ts` lines 132 and 134 and match.

| Item | Estimate, fallback removed | Recorded usage | Expected at current settings |
|---|---|---|---|
| One plan (`plan-story`) | **$0.738 conditional estimate**: planner 2 × (120k × 1.25 + 24k × 5), $0.540; leak checks 8 × (60k × 0.125 + 24k × 0.5), $0.156; a fixed-facts allowance 4 × (60k × 0.125 + 6k × 0.5), $0.042. Without the allowance: **$0.696 conditional estimate**, if the fixed-facts check is not run. Each term is tokens × rate ÷ 1,000,000. | Legacy plans, Terra high: $0.044 to $0.078 (inventory §4) | about $0.08 (unmeasured) |
| One route, scene form (`play`) | **$11.22**: 13 chapter writes $7.09475; memory guard, four chapters, $3.834; wording and titles $0.287775. | Legacy telling, 3 chapters, Terra: $0.212 to $0.294 over 11 to 39 calls (inventory §4) | unknown |
| One route, chapter form | $8.97 (not recommended: not the product form) | as above | unknown |

The legacy telling cost, at Luna's list prices (a tenth of Terra's), comes to about $0.02 to $0.03 for one legacy story. It ignores the current form's extra calls, so it is not a forecast.

**Stage totals (conditional estimates):**
- **Stage 1:** 4 × ($0.540 + $0.156 + $0.042) = **$2.952**, shown as $2.95. This keeps the fixed-facts allowance. Without it the stage is 4 × $0.696 = $2.784, shown as $2.78. The $2.952 is the higher of the two and is the figure this note uses.
- **Stage 2:** 8 × ($7.09475 + $3.834 + $0.287775) = **$89.7322**, shown as $89.73.
- **Both stages:** **$92.68**. With the fallback on, the inventory gives $193.46 for the same design (§7.7). This list does not propose that.

**What the estimates depend on, and why actual spend can differ:**
- **Writes.** The estimate assumes 13 chapter writes per route: the first chapter, then four candidate writes for the offers after each of chapters 1, 2 and 3. Four offers is the most a short route shows (`src/story/state.ts` line 563). Routes with fewer offers write fewer (inventory §7.5 gives the tighter count). The reader reads 4 of the 13 (inventory §7.5), so the unread writes are paid for and are in the estimate.
- **Retries.** Retries are counted up to the writer's failure budget, as the inventory reads it (§7.5). Failures beyond that budget are not counted.
- **Prose-dependent caps.** The input and output caps grow with a chapter's words beyond 1,500 (`src/story/chapter-size.ts` lines 18 and 25). The wording caps grow with the window's bytes and words (`src/story/telling/choices.ts` lines 39 to 43). A chapter longer than the assumed size raises its caps above the estimate.
- **Leak batches.** `modelLeaks` sends one call per batch, and the batches run together (`src/story/leaks.ts` lines 260 and 261). The batch count rises with the number of early briefs. The estimate assumes one batch per check.
- **The fixed-facts allowance is not on plan-story's path.** The $0.042 allows for `checkFixedFacts` (`src/story/checks/invariants.ts` line 124). `plan-story` calls `planStory` (`scripts/plan-story.ts` line 43), and `src/story/planner.ts` makes no call to the check. Its only caller in the production path is `src/story/pool.ts` line 216. So the path plan-story takes does not reach the allowance. The conditional plan estimate without it is $0.696, and the stage figure without it is $2.784.
- **Memory.** The guard counts calls, not jobs (inventory §7.5, §9).

### 5.7 No hard limit, and the two approvals

Neither script has a per-run hard limit. `plan-story` calls `planStory` with no budget wrapper (`scripts/plan-story.ts` line 43). `play` calls `keepWriting` without its `admit` hook (`scripts/play.ts` lines 39 and 71; the hook is at `src/story/play.ts` line 151). `withBudget` exists (`src/llm/budget.ts` line 170), and four other scripts use it (`scripts/villain.ts` line 48, `scripts/optimize.ts` line 58, `scripts/botrun.ts` line 150, `scripts/record-agent.ts` line 46), but not these two. A hard limit would need a per-run `withBudget` guard in both scripts that admits each call before it is made. That is a small code change. It is outside this note.

The owner is approving two different things, and should decide them separately:
- **(a) Accept the estimates and their uncertainty.** The owner accepts that actual spend may differ from the conditional estimates of $2.95 (stage 1) and $89.73 (stage 2), for the reasons in 5.6. A stop-loss would sit outside the code, for example a provider-side spend limit on the key. This note did not check whether one exists.
- **(b) Require a verified hard limit first.** No run until the per-run guard is merged and tested. That gives a limit the script enforces. It is a separate code change, not part of this note.

## 6. Blind reader sheet (step 3)

For the owner. The sheet and the log hold no names, e-mail addresses, account identifiers or other personal data. Readers are coded R1, R2 and so on. Keep the log outside git.

- **The reader sees:** the title; the chapter text of one route; the choice labels as offered at each choice; the ending line.
- **The reader does not see:** the plan, the file name, the tone label, the route ids, the other path, the settings, or any reviewer note.
- **The facilitator** marks the assigned choice in each packet, as the label the reader chose, and checks the mark before the reader starts. A packet with the wrong mark is discarded.
- **Each reader reads one path.** Assign paths at random and balance them across readers. The reader does not know another path exists.
- **Question 1, after the ending:** "What did your choice change?"
- **Question 2, after the ending:** "Where would you have stopped?" Record the chapter number, or "did not stop", and one line of reason.
- **Comparison:** pair the two readers of one plan. If both describe the same change, treat it as evidence to investigate, not as an automatic C3 failure. First check that the two paths differ on the page at the chosen choice. Then read the consequence chapters.
- **Dissent:** record the reader's words, verbatim, in one line, with the reader code and chapter. Mark it "dissent" when the reader disagrees with a reviewer's call on any criterion, or names a problem outside C1 to C6. Count it. Do not argue with it in the log.
- **First use:** two readers per path, for the first plan only, before the rest.

## 7. Follow-up (step 5): written, not opened

Two patterns recur on the pre-final outputs. The card asks for one narrow follow-up per repeated craft failure. Neither is opened here.

1. **Offers that name someone the page has not introduced (C2).** This recurs in two of four plans (§3). It is a wording defect in the choice labels, not a prose-craft failure. Its fix sits in the wording step, which is code. The card's scope excludes that, so the owner must decide.
   - **Failing items:** P-A path A's first-choice offer at `quality/2-austen-lucas-lodge.md` line 210, a role description (the second-choice offer at line 422 is of the same kind); and H-A path A's first-choice offer at `quality/1-holmes-altered-order.md` line 233, a destination place.
   - **Suspected stage:** the choice-wording step, `src/story/telling/choices.ts`: the destination-place exemption (lines 216 to 218 and 240 to 241), and the role descriptions for unmet people (lines 229 to 237 and 240).
   - **One proposed change (covers the destination-place item only):** remove the destination-place exemption for places whose only point is an unmet person, leaving the rest of the rule as it is. A code change, not a prompt edit. The role-description item (line 210) is not covered by this change and needs its own decision.
   - **Matched rerun:** the same plan files at current settings, with the first-choice offers recorded for each route. This needs the paid runs in §5, so it waits for approval.
   - **Routes to protect:** every offer that passes C2 today, including H-B and P-B.

2. **A closing that restarts a scene after the answer.** The judge flagged this in two new endings, one of them H-A (`quality/judge.md` line 21), before the final settings.
   - **Failing pair:** H-A path A against its matched rerun.
   - **Suspected stage:** the final chapter writer, `src/story/telling/write.ts`.
   - **One proposed change:** to be decided later, as wording only. No prompt edit now.
   - **Matched rerun:** the same plan file and the same route ids, run twice.
   - **Routes to protect:** every route that passes C1 to C6 in §3.

No model swap is proposed. No historical benchmark supports one (§1).

## 8. Not verified

- No current-settings output exists. Expected cost is unmeasured.
- Whether each world is in the local database was not checked (no database access).
- Provider spend limits were not checked.
- Plan ids and the legacy plan files are not stored.
- Of the 16 outputs, four were read in full. The offers and quotes in §3 come from those four and from line-level searches. The other twelve were checked from their headers and the inventory.
- The C2 rule is a judgement. It differs from the product's wording step in two respects: destination places (`src/story/telling/choices.ts` lines 216 to 218 and 240 to 241), and role descriptions for unmet people (lines 229 to 237 and 240). §3 gives the sensitivity, which changes only the first.
- Docs only, so no tests were run. Checked: every backticked path named here exists in the tree (a final `ls` pass); every command named here is in `package.json`; each cited line number was checked against source; `git diff --check` is clean.
