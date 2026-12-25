# AR-A8 — Integration checkpoint

Lead, 2026-12-25, on `ar/integration` after merging `main` at `3d7c95fa`. Local only: stubbed models, a throwaway database, no provider keys, no paid calls.

## Recovery

| Case | Proof |
|---|---|
| Work never sent | `tests/queue-resume.test.ts` (1), `tests/author-candidate.test.ts` trace |
| Run died after claiming | `tests/author-candidate.test.ts` trace (lapsed claim taken over by the schedule) |
| Delivered again after the commit | same trace: no second plan, write or offer |
| One candidate to a reader's first choice | same trace: one opening, one offer, published once, chapter 2 reached, no page read |

The trace's payer is the author on every run; models are stubbed, so no spend is recorded.

## Full checkpoint

`npx npm@11.19.1 ci`, lint, typecheck, `db:migrate` on an empty database, `npm test` (207 files; 3019 passed, 6 skipped, 1 expected failure — the C4 defect whose fix waits for B5), `npm run build`, `npm run cf:build`: all passed.

Reader check in headless Chrome, 1280×800 and 390×844: 4 reads per 10 s when settled; one read in flight while one was stalled for 20 s and one follow-up after it; none while hidden; one on return; the choice recorded once; no console errors or horizontal overflow.

## Not proven

A real queue, the deployed schedule, a live model, and any cloud service.

## Before deploying

Run migration `0048_ask_recovery` before the new code. `wrangler.jsonc` adds a `*/10 * * * *` schedule for recovery; rolling back must revert the code and the schedule together.
