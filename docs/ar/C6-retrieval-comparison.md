# C6: retrieval comparison on synthetic data (offline)

Card C6 of the architecture review, base 3a1ceeb, branch `ar/c6-1`. Synthetic material only: hand-set test vectors, no model, network or paid call, and no production path turns semantic search on. Consumes C2's labelled fixture, `tests/fixtures/ar-grounding-cases.json`, from the test only.

Checks: `tests/world-passage-index.test.ts`, 36 tests passed (34 existing, 2 new in "retrieval comparison on the labelled Ledger House"). Command (test database on port 54511): `env -u OPENAI_API_KEY -u ANTHROPIC_API_KEY -u LLM_FALLBACK_API_KEY -u CLOUD_DATABASE_URL -u PGHOST -u PGHOSTADDR -u PGSERVICE -u PGSERVICEFILE DATABASE_URL=postgres://eoo:eoo@localhost:54511/eoo npm test -- tests/world-passage-index.test.ts`. Also `npx eslint tests/world-passage-index.test.ts` clean, `npm run typecheck` exit 0, `git diff --check` clean.

## What the synthetic run can and cannot say

- Each paragraph and each query carries one hand-set topic (house, ownership, telling, witness, flood). A query finds a passage because the labels match, not because a model judged them close. Vector recall and vector wrong-passage counts therefore reflect the labels. They test plumbing only: they say nothing about retrieval quality, and nothing about which embedding model or threshold to use.
- The expected passages come from C2's labelled records (the lives fact, the claim and its correction, the flood event, the witness knowledge). The pins and allowed passages come from C2's cases `C2-ADDR-BEFORE`, `-AFTER` and `-FINAL`. The answer keys stay in tests.
- Only the embedding service is stubbed. The lexical scorer, the cut, the merge and the ledger are the product's own code.

## Method

- Book: C2's *The Ledger House* (three chapters, six paragraphs), ingested as markdown. One entity, Agnes Pell, so a knower view resolves. Corbin is left out: his name's short substrings ("in", "to") would add entity hits that compete for top-k.
- Fixed top-k = 2 in every mode. Four queries × three pins (through chapter 1, 2, 3) = 12 cells per mode. Knower cells: the combined mode as Agnes at the same pins, 12 cells.
- Lexical = `worldSearch` without `semantic`. Vector = `nearestPassages` with the query's test vector at the same cut. Combined = `worldSearch` with `semantic: true`, which sends the query to the stub.
- The test sets `semantic: true` only on its own views. Only one product gate reads it (`src/agents/tools/world.ts` line 695), and no production caller sets it. The test setup also rejects any non-local fetch.

## Results (one local run)

| Mode | Recall of 10 labelled passages | Wrong passages | Chronology violations | Knower passages | Query time, mean / max (ms) | Ledger rows / embedding calls |
|---|---|---|---|---|---|---|
| lexical | 6 (0.60) | 12 | 0 | 0 of 12 cells | 0.97 / 2.41 | 0 / 0 |
| vector | 10 (1.00) | 0 | 0 | 0 of 12 cells | 1.11 / 2.52 | 0 / 0 (direct call; see cost) |
| combined | 10 (1.00) | 12 | 0 | 0 of 12 cells | 6.34 / 8.27 | 12 / 12 |

- Lexical misses the paraphrase "someone else was the rightful owner", which shares no word with the book: no passage at any pin. Vector and combined return the claim at every pin and the correction at pin 3.
- All 12 wrong passages come from lexical matches. Vector adds none. Combined keeps the same noise, because lexical hits still fill the top-2 wherever vector had nothing.
- Vector returns nothing for a query whose labelled passage lies after the pin (the flood at pins 1 and 2, the witness account at pin 1). A later passage does not leak in, even as the nearest topic.
- Query time: one untimed warm-up call, then 12 timed calls per mode, in process, on a local database, from a single run. Combined includes the stub, the ledger write and the admission lock, so it is not a provider round trip. Not a benchmark; the figures vary between runs.

## Cost evidence: missing

- No provider call was made. The stub reports 1,000 synthetic tokens per call, so the 12 combined ledger rows carry a computed cost from synthetic usage. It is not a billed amount, and the price path was not checked against any provider invoice.
- The vector-only comparison calls the index directly and records no ledger row, so this harness holds no cost for that path. In product, the combined path records one `world-search` row per query that reaches the index.
- The cost of a live query is unknown. It needs measured usage from a capped live run. Index building (one request for six paragraphs) also writes a synthetic row, not counted above.

## Opt-out, restricted views and revoked index

| Behaviour | Check | Result |
|---|---|---|
| Not allowed: nothing sent, words only | existing "sends nothing and finds words only while the book is not allowed" | passes, unchanged |
| Only the owner allows; owner or superadmin revokes | existing "allows only the book's owner, and revokes for the owner or the superadmin" | passes, unchanged |
| Revoked: vectors gone, nothing read or sent | new "a revoked book adds nothing to vector or combined retrieval and sends nothing, so combined reads as lexical" | passes: no vectors; vector empty; combined equals lexical in 12 cells with 0 rows and 0 calls; `indexWork` returns `no_consent` with no call |
| Revocation during a send | existing "holds a revocation back while a send is in flight, then deletes what the send stored" | passes, unchanged |
| Knower view | new comparison: 12 cells | 0 passages, 0 embedding calls |
| Cut at a pin | new comparison: 36 cells in all modes | 0 passages after the pin |
| Another world | existing "keeps a world's index to its own works" | passes, unchanged |
| Reader-world view | not exercised; it needs a reader world | `nearest` returns [] before any call (code reading only) |

## Observations in product code (not changed)

1. Lexical scoring is substring-based and keeps two-letter words (`tokensOf`, lines 669–673; `scoreOf`, lines 676–680). "at" matches "that" and "book" matches "books", which is where the lexical noise comes from.
2. Passages with equal score sort by paragraph number, ignoring the chapter (`paragraphNumber`, line 439; sort, line 777). At pin 2, "who kept the books" returns 2/p1 ahead of 1/p2. The cut is unaffected.
3. Scores are not on one scale: a lexical phrase hit can reach 1.5, while a cosine similarity is at most 1.0 (lines 676–680 and 722–726). The grid had no case where this changed the order. This is from reading the code, not a measurement.
4. Top-k is shared across kinds (entity, fact, event, knowledge, passage). One entity name match takes a slot; this is why Corbin is not in the grid.
5. `NEAREST = 8` and `SIMILAR_MIN = 0.2` are marked "untuned" with no measured basis (`src/world/passage-index.ts`, lines 28–30). This comparison does not tune them.

## Decision and next step

- This artifact decides nothing about retrieval quality, about enabling semantic search, or about any embedding model. The semantic flag stays unset in production.
- A live experiment needs explicit privacy approval first: queries are model-written and would be sent to a provider, and real books would be embedded. It also needs a separate capped evaluation with measured cost. Neither has been started here.
