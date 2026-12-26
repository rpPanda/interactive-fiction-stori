# ifstori · From first page to second book

Product roadmap · 16 December 2026 · baseline `511a367` · proposed work, not a release log

**Bet:** a reader will come back if they can sample a good book immediately, see a decision change the story, and reach an ending worth telling a friend about. Win that experience for one short book before increasing catalogue size or traffic. The first audience is a fiction reader with a spare evening, on phone or laptop. The first distribution channel is a reader sending one other reader a book.

**What to protect:** a novel with choices, a real ending, and an edition that belongs to its reader. Never put a score, choice popularity, a risk label, a streak, a referral counter or an upgrade wall between a paragraph and its consequence. Keep “ifstori” and the edition number on the cover (owner, 25 December 2026; it replaces “Edition of One”). No new brand system.

## What is already here

- `/` shows a landing page when sign-in is required and the visitor is signed out. Its primary button goes to sign-up. Covers already link to back covers. `proxy.ts` already admits GET/HEAD for `/`, `/t/<slug>` and `/t/<slug>/first`. `previewOf` checks access and prepared prose. The first chapter is a sample, **not** a reserved story.
- `Reader.tsx` already has passage reveal, choices, retry, an ending and next-title suggestions. The journal has night mode and type sizes. Your books and library sync exist. Improve discovery and reliability before adding settings.
- `/e/<id>` already displays editions, with sharing, reporting and moderation. The site gate currently intercepts signed-out requests to this path. “Public” in the database does not establish public internet access or the owner's consent to a wider audience.
- `src/story/play.ts` writes offered continuations; `src/story/service.ts` separately handles admission, outstanding work and shelf preparation. Changing only one loop can cause endless polling. The older cost and writing samples are **not** a current baseline. Read [the assessment](../../docs/stories-to-vet/short-quality-assessment-2026-12-11.md).
- `/looks/[world]` already lets a world's author set its reading page (the kit: faces, inks, night page, openings, ornament), with a live preview and three model-drafted kits checked by `checkKit`. An edition keeps the kit of the version it pinned. The author-styling cards ([05](05-author-style.md)) harden and extend this; they do not rebuild it.
- `wrangler.jsonc` declares a $20 monthly story limit. Confirm effective limits, available budget, provider pricing and actual inventory with the operator before any live trial. A configured cap is neither a spend approval nor a forecast.

## Dispatch board

Read from the top. Within each wave the **Requires** column is binding; a new wave is a planning horizon, not permission to skip a dependency. IDs link to the complete work order. H = Haiku, L = Luna, PM = owner/reviewer. One row per assignment. All rows start unassigned.

| Wave | Card | Lead | Requires | Deliverable |
|---|---|---|---|---|
| 0 · Establish evidence | [M1](01-evidence.md#m1) | L | local DB | Private, idempotent reader milestones |
| 0 | [M2](01-evidence.md#m2) | L | M1 | Reader hooks and latency samples |
| 0 | [M3](01-evidence.md#m3) | H | M1; validate with M2 | Reproducible cohort report |
| 0 | [Q1](01-evidence.md#q1) | H + PM | none for offline inventory | Current story review protocol and findings |
| 0 | [C1](01-evidence.md#c1) | L | none; serialize package scripts with M3 | Reconciled spend report |
| 0 | [O1](04-operations.md#o1) | H | approved CI host | Repeatable local and PR checks |
| 1 · Get to the ending | [R1](02-reader.md#r1) | H | none; capture baseline before rollout | One-tap prepared sample |
| 1 | [R2](02-reader.md#r2) | H | M2 | Visible reading controls and accessible navigation |
| 1 | [R3](02-reader.md#r3) | L | R2 | Wait, retry and resume without losing place |
| 1 | [R4](02-reader.md#r4) | H | R3, M3 | Ending, feedback and next book |
| 1 | [C2](01-evidence.md#c2) | L | C1, M2, M3, Q1, R3, approved comparison | Bounded write-ahead experiment |
| 1 | [O2](04-operations.md#o2) | PM + H | operator access | Recovery drill |
| 1 | [O3](04-operations.md#o3) | L | approved mail service | Password recovery |
| 2 · Test distribution | [B1](04-operations.md#b1) | PM | M3, Q1, C1, R1–R4, O1–O3 | Small invited beta and go/no-go |
| 2 | [G1](03-growth.md#g1) | H | R1 | Shareable public sample metadata |
| 2 | [G2](03-growth.md#g2) | L | B1 go, explicit audience approval | Opt-in signed-out edition reading |
| 2 | [G3](03-growth.md#g3) | H | G1, G2, R4 | Share at the ending and measure recipient interest |
| 2 | [O4](04-operations.md#o4) | L | O3, B1 wait evidence | Optional one-shot ready email |
| 3 · Invest on evidence | [G4](03-growth.md#g4) | PM + H | G3 pilot | Editorial discoverability test |
| 3 | [G5](03-growth.md#g5) | PM + L | B1, capacity and rights; A4 before step 3 | One new world and one author pilot |
| 3 | [G6](03-growth.md#g6) | PM | G3, demonstrated demand | Compare editions prototype; decision on forks |
| 3 | [B2](04-operations.md#b2) | PM | B1, C1 | Pricing and scale decision |
| 3 | [A1](05-author-style.md#a1) | L | R2; may run earlier with spare capacity, never ahead of a wave 1–2 card | Kit floor: merged font files, licences, retired faces, rules that bind saves only |
| 3 | [A2](05-author-style.md#a2) | H | A1; may run earlier with spare capacity, never ahead of a wave 1–2 card | Reader's comfort holds at the vocabulary's bounds |
| 3 | [A3](05-author-style.md#a3) | PM + H | A1, B1 go; five kits decided 17 Dec 2026 | House kits (five): a finished page with no key |
| 3 | [A4](05-author-style.md#a4) | L | none; merge before G5 step 3 | Drafting admitted against site limits, cost line, atomic daily limit |
| 3 | [A5](05-author-style.md#a5) | L | A3, G5 step 3 evidence of editor friction | Kit editor essentials |
| 3 | [A6](05-author-style.md#a6) | PM | B1, M3, G5; A3 for step 4 | Does an author's page help or hurt reading? |

**First assignments:** Luna → M1; Haiku → R1 in a separate worktree. After review Luna → M2; Haiku → M3. C1 and Q1 can start independently with available capacity. Don't hold back sample usability for a mail vendor or the cost experiment. Don't delay a beta waiting for C2 if the measured cost already fits the approved trial.

## How we decide

**North star: second-book conversion.** Of first-time observed short-book starters, how many reach the ending of that book within seven days, then start a distinct edition within seven days of that ending? Report raw counts with mature denominators. Also show finishing and returning separately. See M3 for exact windows. This measures behaviour; “would read again” measures intent.

| Observation | Next decision |
|---|---|
| Test readers cannot reach prose | Fix R1 or empty inventory first; no more sign-up copy experiments. |
| They read but do not choose | Watch the first choice. Separate confusing controls, waiting and lack of interest in the writing. |
| They choose but abandon during waits | R3, then revisit C2. Saving tokens at the expense of readers is not a win. |
| They finish but cannot describe a consequence | Return to Q1 with the relevant routes before more traffic. |
| They finish and want more but do not begin | Check R4 inventory, repetition, account recovery and cost refusals. Test G5 only for an actual content gap. |
| They return but friends bounce | Inspect the shared link signed out, its preview, opening and next step. Do not start a referral subsidy. |

## Execution contract for both models

Copy this into a fresh implementation session, filling in the ID:

> Implement only card **[ID]** in `plan/roadmap/`. Read the README and linked card, nearest AGENTS.md, package.json, relevant installed Next.js guides, current owning code and named tests. Check branch/status. Verify the prerequisites and reproduce the starting state. If already shipped, report evidence instead of duplicating it. Follow the numbered steps in order. Own only the card's named area, directly corresponding tests and styles. Do not widen permissions, invent missing product decisions, spend money, access production, deploy, push or merge. If a required capability is missing, a check fails twice, or the card conflicts with current code, stop with evidence and the smallest decision needed. Return the handoff below.

- **Scope:** paths are relative to the repo; quote shell paths containing `[slug]` etc. A symbol is a starting point, not a line-number contract. Keep reader-facing language British, plain and brief. Follow `PRODUCT.md` and `DESIGN.md`; use the applicable repository skills. For database changes use the next free migration number, an isolated local database, `npm run db:migrate` and `npm run db:types`; inspect generated drift. One migration owner at a time.
- **Concurrency:** separate worktrees and databases for parallel writers. Serialize `Reader.tsx`, `proxy.ts`, `src/db/types.ts`, auth config, `package.json` and their shared tests. Review the merged contract before launching dependents. No task depends on another agent's unmerged edits.
- **Checks per card:** use `npm test -- tests/<name>.test.ts` with the listed test stems, plus any directly changed suite; `npm run typecheck`, `npx eslint` on changed TS/TSX. For UI work run the browser matrix in [02](02-reader.md#browser-matrix). For a docs/report-only card check paths, calculations and examples instead. Mark unavailable evidence **blocked**, not passed.
- **Integration owner:** inspect the diff, run `npm run lint`, `npm run typecheck`, `npm test` once on the integrated wave and `npm run build` for app changes. Verify Worker packaging with `npm run cf:build` for proxy, runtime, email or image changes in a configured environment. No real model calls in tests. Never repair a failure by deleting coverage or relaxing a gate.
- **Rollback:** default to reverting the card's application diff in reverse dependency order. Leave additive tables dormant; never delete a reader's edition, replay a paid call or roll back data as a shortcut. An exposed link or email cannot be recalled; check that boundary before rollout.

**Handoff format:** `ID / ready for review | blocked / base revision / files / observed before → after / commands and results / browser or report evidence / unverified cases / rollback / next eligible ID`. Show counts, not personal data. The reviewer records completion and release decisions separately from code completion.
