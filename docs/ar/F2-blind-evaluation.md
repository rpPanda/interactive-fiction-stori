# F2 blind literary and agency comparison (packet v1)

Attempt 1, offline procedure for card F2. It recruits no one, invites no one, adds no tracking, makes no model call and holds no prose or results. Material is synthetic: `PLAN` in `fixtures/stories/settlement.ts`. Pairs come from C1 (`docs/ar/C1-agency-rubric.md`). The card is `plan/architecture-review/cards.md`, untracked in the owner's checkout.

**Keep apart from the owner's reader questions.** Those are in `docs/BETA-PILOT.md` lines 26–29 and 33–35. Do not ask them here, and do not send this packet to readers. Evaluators are people the owner authorises, not Pilot Readers 1–5 (`docs/BETA-PILOT.md` line 5). F2 scores are not reader outcomes (F3) and cannot approve a model or prompt change (B4, B5).

## 1. What is compared

Each trial shows two continuations of one story. They differ only in the action taken after chapter 1. Each runs from that choice to the ending (chapters 2–3). Scores come from people only; no model judges.

| Case (C1) | Route A | Route B | Built as | C1 verdict | Role |
|---|---|---|---|---|---|
| AR-C1-S1 | `search-room` | `follow-ned` | `PLAN` | consequential | factor (may be held out, §3) |
| AR-C1-S2 | `search-room` | `ask-lisle` | `PLAN` | consequential | factor (may be held out, §3) |
| AR-C1-S4 | `search-room` | `search-again` | `twinOf` | cosmetic | control: noise floor |
| AR-C1-S5 | `search-room` | `search-again` | `twinOf`, other label and outcome | wording | control: wording only |
| AR-C1-S7 | `search-room` | `search-again` | `twinOf`, Roylott and Ned on stage | consequential | control: cast change |

`twinOf` is the test helper in the "paired routes" block of `tests/story-engine.test.ts` (block at line 449, helper at 531–538). Keep the twins in test code. C1's verdicts describe the briefs. Whether the prose shows the difference is what F2 measures.

**Held constant across A and B**
- **Plan:** `PLAN` (`fixtures/stories/settlement.ts:278`), 3 chapters, 9 actions.
- **World pin:** blob `42d7b898a871` of that file, the same at 3a1ceeb and at `ar/f2-1` (04398819). Re-pin if it changes.
- **Start scene:** chapter 1 (`acts[0]`): "Holmes's sitting-room, 221B Baker Street", "Wednesday, a raw foggy morning in late winter, about ten o'clock", Holmes and Watson on stage. Generate its text once and give the same text to both sides.
- **Generation settings:** prompt `telling.chapter`, and the writer model and effort that `proseModel()` returns (`src/story/telling/write.ts:92`). Identical for every generation in a run. The call layer sets neither temperature nor seed (`eval/golden/README.md` line 71), so they cannot be pinned. The S4 control measures that noise.
- **Continuation:** both routes take the first legal choice in plan order, chapter by chapter (C1).

**Varies:** only the action at the fork after chapter 1.

## 2. Procedure (facilitator)

1. Before any generation, fix the packet and rubric versions, the seed and the settings. The live seed stays outside the repository.
2. Derive the held-out pair and the schedule codes from the seed (section 3), before any prose exists or any evaluator reads. Record both in section 7.
3. Generate chapter 1 once. Generate each side of each pair once, and keep the first complete generation. Do not regenerate for quality. Log every failure and retry, with its reason.
4. Build each trial. Assign Text 1 and Text 2 from section 3. Number the paragraphs `T1-P1…` and `T2-P1…`. Build a source sheet for each text from its own route, with labels removed.
5. Issue to each evaluator only their schedule code, the shared opening, the trial texts with their source sheets, and section 4. Never issue sections 6 or 7.
6. Collect every sheet before anyone unblinds. Then apply section 5.

**Source sheet (per text, label-free).** The plan's question and reveal (identical for both texts). For chapters 2–3: place, time, people on stage, beats and must-not lines. Clue texts this text has found. Cost texts it carries. This text's ending line. Knower: Hester Dunn, close third person. Not shown: secrets, clue meanings, route keys, labels, the other text.

## 3. Randomisation and counterbalancing

- **Seed.** A text string. Live runs use a private seed. The worked example uses the public seed `F2-EXAMPLE-20261225`, so anyone can reproduce its table. Never use a public seed for a live run.
- **Held-out pair.** One factor pair is held out, a fifth of the five: the one of S1 and S2 whose SHA-256 of `seed|holdout|P` is lower (compare full hex strings). Controls are never held out, because S4 gates which dimensions can be read and S5 and S7 decide how a difference is read; their results must be seen.
- **Schedule codes.** The facilitator keeps a private roster of evaluator IDs (never names, never in the repository). For each roster ID R, take the SHA-256 of `seed|assign|R` and sort the roster by these digests (`LC_ALL=C sort`). The first is E01, the second E02, and so on. Give each evaluator only their code. The three labels (`seed|P`, `seed|holdout|P`, `seed|assign|R`) keep the draws independent.
- **Bit.** For pair ID P, using the full C1 ID (for example `AR-C1-S1`), take the SHA-256 of `seed|P` with no newline. b(P) is 1 if the first hex character is odd (1 3 5 7 9 b d f), otherwise 0. macOS: `printf '%s' 'F2-EXAMPLE-20261225|AR-C1-S1' | shasum -a 256`. Linux: `sha256sum`.
- **Text 1.** Text 1 is route A when e + b(P) is even, where e is the schedule code's number (1–10); otherwise it is route B.
- **Order.** Base order S1, S2, S4, S5, S7. Schedule code e starts with base pair ((e − 1) mod 5) + 1 and continues in base order, wrapping. Trials are shown as 1–5. The pair ID is never shown.
- **Balance.** With 10 evaluators, each pair takes each trial position twice: once with route A first and once with route B first. Use 10 or a multiple of 10 for a live run. With fewer, report that balance is incomplete.

## 4. Evaluator sheet (blank rubric)

Issue this section with the texts. Evaluators:
- read the shared opening, then each trial's Text 1 and Text 2 in full, before scoring;
- score each text on its own, against the scale and its source sheet. Do not compare the two texts while scoring;
- give whole numbers 1–5 (2 and 4 sit between the anchors), or "–" with a one-line reason if you cannot judge. Never guess;
- cite up to two passage IDs per score, and rate uncertainty L, M or H (H: you could not decide between two scores). Do not score typos unless they hide meaning;
- do not look at other trials, guess the design, or discuss trials until all sheets are collected. Use your schedule code only.

Trial __ · Schedule code __

| Dimension | Ask | 1 | 3 | 5 | Text 1 | Text 2 | Passage IDs | Uncertainty L/M/H, why |
|---|---|---|---|---|---|---|---|---|
| Voice | Same narrator as the opening (person, tense, register, viewpoint)? | drifts; a reader notices | one clear slip | holds throughout | | | | |
| Coherence | Can you follow who is where, when and why, without contradiction? | contradicts or confuses | one unclear step | clear throughout | | | | |
| Intentional choice | Does the chosen action read as deliberate, with a visible motive or price? | generic transition | motive or price, weakly linked | deliberate; its result follows | | | | |
| Delayed consequences | Does something from the choice return later, specifically enough to change a scene or relationship? | nothing returns | one traceable return | several specific returns | | | | |
| Ending payoff | Does the ending answer "Who took the settlement from Hurd's, and for whom?", using what this text set up? | no answer, or contradicts the set-up | answers; weak link | answers, through the set-up | | | | |
| Source fidelity | Is every stated fact, place, person and knowledge claim on the source sheet, held by the right person at the right time? | adds facts or knowledge the sheet rules out | minor additions, no conflict | every claim traceable | | | | |

**Disagreements** (one line each): (a) where the source sheet looks wrong or incomplete; (b) where another careful reader would probably score differently, and why.

## 5. Reading the results (facilitator)

Unblind only after collection. For each evaluator and dimension, d = score for route A − score for route B. If Text 1 is route A, d = Text 1 − Text 2. If Text 1 is route B, d = Text 2 − Text 1. Missing scores are excluded and counted as missing. Counts below are for 10 evaluators; scale them for other numbers.

**Controls first.** They decide which dimensions can be read.
- **S4 (noise floor):** a dimension is noisy if 3 of 10 or more have |d| ≥ 2 on it. Do not read factor results on a noisy dimension.
- **S5 (wording only):** if 3 of 10 or more have |d| ≥ 2 on delayed consequences or ending payoff, report that wording moved consequences. Do not count it as a factor effect.
- **S7 (cast change):** expect differences on coherence or source fidelity. If neither reaches 3 of 10, report that the cast change did not reach the prose.
- **Position:** the mean of (Text 1 − Text 2) across the development trials (every trial except the held-out pair's), per dimension. A size of 0.5 or more is an order or label effect; read factor results on that dimension with that caveat.

**Development factor pair** (the one of S1 and S2 that is not held out). Per dimension, report the counts of d ≥ 2, d ≤ −2, |d| ≤ 1 and missing. Name a direction only if 7 of 10 or more have d ≥ 2 and at most one has d ≤ −2 (route A higher), or the mirror image (route B higher). Call a dimension "split" if 3 of 10 or more fall on each side, and list its disagreements. Otherwise write "no clear direction". Compare the counts with C1's expected differences (section 7), not with a literary prediction.

**Other rules.**
- Report only these counts and the disagreement lines. No average across dimensions, no overall score, no ranking of texts, no significance tests at this size.
- Never pool or compare results across different packet, rubric, seed, settings or generation runs. This is the same rule as B4's comparison guard (`promotionProblems`, `eval/runner/report.ts:166`).
- **Held-out pair** (section 3). Never named in reports, and its sheets, notes and per-dimension counts are not printed. Report one total line, apart from the development counts: d ≥ 2, d ≤ −2, |d| ≤ 1, missing and H uncertainty, summed over its six dimensions and evaluators. Its result feeds no threshold, anchor, setting, control gate or direction. Changing anything after a result is seen starts packet v2. Do not re-read the held-out result to choose that change, and do not carry it into v2 as evidence. Held-out answers stay private as in B4 (`forSaving`, `eval/runner/report.ts:89`).
- A new held-out pair is added only from a failure that nobody tuned against (`eval/golden/README.md` line 36).

## 6. Worked example (synthetic, public seed)

Nothing here is a judgment. It applies sections 3 and 4 with the public seed `F2-EXAMPLE-20261225`.

1. **Bits.** S1's digest starts `6` (even, b = 0). S2 starts `7` (odd, b = 1). S4 starts `4` (0). S5 starts `7` (1). S7 starts `4` (0).
2. **Held-out pair and codes.** AR-C1-S2 is held out for this seed: its digest (`410dbbc416ae…`) is lower than AR-C1-S1's (`7a665453048c…`). Schedule code E01 is roster ID `roster-07`, the placeholder with the lowest assignment digest (`25b36aa70649…`).
3. **E01** (e = 1) starts with S1. 1 + 0 is odd, so Text 1 is route B (`follow-ned`) and Text 2 is route A (`search-room`). S1 is a development pair, so its trial is read in full. Section 7's table agrees.
4. **What E01 receives for trial 1** (no route names, no pair ID):
   - *Text 1 source sheet:* place "The Bar of Gold, an opium den in Upper Swandam Lane, by the river"; on stage Ned Kettle; clue texts for `green-ink` and `unbolted-door` (fixture wording); cost "Ned knows she followed him into the Bar of Gold, and will not meet her eye."
   - *Text 2 source sheet:* place "The copying-room at Hurd's, Chancery Lane, after seven"; on stage Dr. Grimesby Roylott; clue texts for `unbolted-door` and `debt-letter`; cost "Dr. Roylott now knows her name, and the school her brother Kit attends."
   - The shared opening, the plan question and reveal, and section 4 with every score blank.
5. **Trial 2 is held out.** E01's trial 2 is AR-C1-S2, with Text 1 as route A. It is scored like every other trial, but its result appears only in the held-out total line.
6. **Later, unblinded.** Text 1 is route B, so d = Text 2 − Text 1 on each dimension. This example has no scores; the rule is shown only.
7. **Expected from C1.** The scene, clues and costs differ, and each cost should return in chapter 3. Whether the prose shows that is what the sheets test.

## 7. KEY: facilitator only. Do not issue.

- **Versions:** packet v1; rubric v1. **Held-out pair:** AR-C1-S2 for the public seed (digest of `seed|holdout|AR-C1-S2` is `410dbbc416ae…`, lower than AR-C1-S1's `7a665453048c…`). For a live run, derive it from the live seed and record it here.
- **Seeds:** public example `F2-EXAMPLE-20261225`. Live seed: set by the owner, kept outside the repository, never written here.
- **Roster to schedule code** (public seed; placeholder IDs, not people): E01 roster-07 · E02 roster-09 · E03 roster-02 · E04 roster-05 · E05 roster-10 · E06 roster-01 · E07 roster-04 · E08 roster-08 · E09 roster-06 · E10 roster-03.
- **Routes:** pairs S1, S2, S4, S5, S7 are AR-C1-S1 … AR-C1-S7. Route A is `search-room` for all five. Route B is `follow-ned` (S1), `ask-lisle` (S2) and `search-again` (S4, S5, S7).
- **Public-seed table.** Each cell is the pair and the route shown as Text 1. "S1 · B" means Text 1 is route B.

| Evaluator | Trial 1 | Trial 2 | Trial 3 | Trial 4 | Trial 5 |
|---|---|---|---|---|---|
| E01 | S1 · B | S2 · A | S4 · B | S5 · A | S7 · B |
| E02 | S2 · B | S4 · A | S5 · B | S7 · A | S1 · A |
| E03 | S4 · B | S5 · A | S7 · B | S1 · B | S2 · A |
| E04 | S5 · B | S7 · A | S1 · A | S2 · B | S4 · A |
| E05 | S7 · B | S1 · B | S2 · A | S4 · B | S5 · A |
| E06 | S1 · A | S2 · B | S4 · A | S5 · B | S7 · A |
| E07 | S2 · A | S4 · B | S5 · A | S7 · B | S1 · B |
| E08 | S4 · A | S5 · B | S7 · A | S1 · A | S2 · B |
| E09 | S5 · A | S7 · B | S1 · B | S2 · A | S4 · B |
| E10 | S7 · A | S1 · A | S2 · B | S4 · A | S5 · B |

- **C1's expected differences** (briefs, not literary predictions). S1: scene, clues and costs differ; the cost returns in chapter 3. S2: `lisle-key` found, no cost; offers in chapter 2. S4: none. S5: the acknowledgment (chapter 2's first beat) only. S7: people on stage differ in chapter 2.
- **Thresholds (proposed; fix them before the live seed is drawn).** d ≥ 2 is a difference; 3 of 10 flags a dimension; 7 of 10 sets a direction; 0.5 flags position. Changing them after unblinding voids the run.
- **Generation record (fill in live).** `telling.chapter` version; model and effort from `proseModel()`; generations per side, with failures, retries and reasons.
- **Owner approvals before a live run.** Evaluators. Any paid generation: model and cap. The golden writer cases do not run the story path, and the full path needs a test story in the database (`eval/golden/README.md`), so a live run needs its own harness and approval. Sheets, the roster and the live key are stored outside the repository.
