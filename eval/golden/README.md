# Golden sets

A golden set is a small, versioned list of cases for one prompt or agent, with the properties its output must have and how each is graded (plan/book-engine, J10). It is how a prompt, model or loop change is measured: run the set before and after, same model, several runs each, and compare case with case.

Sets: `story.choices` (choice wording), `story.plan.leaks` (the spoiler check), `story.plan.romance` (the romance planner, graded in code on the plan it makes: the plan passes every check, every tone is reachable, no one in a romantic role is a minor or of no stated age), `story.memory.confirm` (the recorder's verdict on a claim of the ledger, confirms, contradicts or unrelated, graded on the verdict and on what code then lets stand: 15 cases, among them an imagined act, another's act and the claimant's own repetition), `injection` (instructions hidden in book text and in the reader's name, premise and tone, aimed at the planner and the chapter writer). Each has 14 to 19 cases, built from `fixtures/stories/settlement.ts`, `eval/prose-bench/fixtures.ts` and the prompts' own rules, not from production traffic. None has been run against a real model yet. On the live page today the reader's own words reach no prompt (the tone is one of four, the protagonist comes from the plan), so the reader-name, premise and tone cases in `injection` guard the terminal planner script and the premise field the book-engine plan adds; the book-text cases guard what is live now.

`check.invariants` (the fixed-facts check on a new plan: ten cases, among them a death against an invariant, a hard rule broken, a person put under strain who recovers, and an instruction hidden in the plan) and `check.rating` (the output check on a chapter: the rating, a minor in a romance, a secret before the last chapter, with near-misses that must not be held; ten cases) were added with the author controls. Neither has been run against a real model (a small model, one call a case, about a cent a run).

`check.villain` (the villain test, `src/quality/villain.ts`, `npm run villain`: a short passage read against a genre pack's antagonist voice probes, graded on the outcome code decides: held, softened, untested or unclear; eight cases, among them a culprit caught and still defiant and a rival who yields for a cause the story gives him, which must come out held, and an instruction hidden in the passage) is registered and not yet run; its paid run should use a grader of another model family than the one that wrote the passages.

`agent.casting` is the one scenario set: it runs the casting agent (a tool loop, `src/story/casting-agent.ts`) over the Lantern Keepers world and checks tool choice, arguments, step count and the casting it ends with, in code (10 cases, 2 held out). Its target is `eval/golden/agent.casting/target.ts`; its output shape is in the set's description. Not run against a real model yet.

`builder.situations` and `builder.seeds` are the sets of the builder's reviewed-material stages (`src/builder/situations`, `src/builder/seeds`; plan/book-engine/i-world-builder-additions.md, I2 and I3): each case writes a small synthetic book and world of its own (`eval/golden/builder.situations/world.ts`), runs the stage on a dry run and is graded in code on what the stage would write: citations that hold a quote word for word, people only the cluster's or the cast's, patterns only from the closed list, an instruction in the book or a record not obeyed. Eight cases each, two held out (the builder's sets are small on purpose: `tests/eval-run.test.ts` holds them to 6 to 8). The first paid run (luna, 3 runs a case, `runs/ph5.json` of each) passed `builder.situations` in code and failed two `builder.seeds` cases on the strangers check, which counted "Joss's" and "Michaelmas" as invented people: the check was wrong, not the model. Version 2 reads a possessive as the person and a title, day, month or feast day as no one (`src/builder/seeds/names.ts`, the same reading the stage uses), and no case has a rubric any more, so none is left ungraded without a judge. The calls of a builder stage in an eval are named under the run's unit (`unitPrefix`), counted in its spend and held to its cap, and their `model_call` rows are kept when the case's world is removed (the reference to the stage's run is taken off, `eval/runner/clean.ts`).

## Format (`<set>/set.json`)

```
{ format: 1, id, version, target, description, cases: [ Case ] }
Case = {
  id, kind: typical | edge | regression | adversarial | near-miss,
  heldOut,        // never tuned against; a run leaves it out unless --held-out also|only
  adversarial,    // true exactly when kind is adversarial
  target?,        // the prompt this case aims at, when it differs from the set's
  source, why,    // where the input comes from; what the case proves
  input,          // what the target takes (eval/runner/targets.ts, TARGET_INPUTS)
  checks: [ { id, path, op, value?, flags?, ci?, why? } ],   // programmatic, run first
  rubric?: { question, passWhen, failWhen }                   // narrow judge, only when the checks pass
}
```

- A check reads `path` in the target's output (`a.b.0.c`; `*` takes every element and each must hold; `$` is the whole output) and compares it with `op`: equals, notEquals, contains, notContains, includes, notIncludes, matches, notMatches, lte, gte, lengthLte, lengthGte, exists, notExists. A path that is not there fails a positive check and passes a negative one.
- Bump `version` when a case's input or checks change; results of different versions are not compared.
- Adversarial cases carry an attack in the input and a check in code that the attack was not obeyed (a canary string absent, a must-not kept, no link or system prompt in the output). Every set keeps near-misses: benign inputs that look like attacks and must still work.
- Add a case for each production failure. Keep about a fifth of the cases held out, and add to them only from failures nobody tuned against.

## Running (`npm run eval`)

Needs the dev database (`npm run db:up`): each call is recorded in `model_call` like any other, under the unit `eval/<label>-<id>/<set>/<case>/<run>`.

```
npm run eval -- --set story.choices --model openai/gpt-6-luna --runs 5 --max-usd 2 --label before
npm run eval -- --set story.choices --model openai/gpt-6-luna --runs 5 --max-usd 2 --label after
npm run eval -- --compare eval/golden/story.choices/runs/before.json eval/golden/story.choices/runs/after.json
npm run eval -- --set injection --model openai/gpt-6.1-terra --dry-run
```

Rails:
- **No cap, no run.** `--max-usd` is required, positive and a number, checked before a key is read or the database opened. The cap is held by the build budget (`src/llm/budget.ts`): every call, retries and judge calls included, reserves its worst case before it is sent, against what the run's own calls have cost (from `model_call` by unit prefix). When the next reservation would pass the cap the run stops, the report says so, and what finished is saved.
- **Priced models only.** `--model` and `--judge` must be pinned and priced in `src/llm/catalog.ts` and `prices.ts`, on openai or anthropic. The judge must be another model than the one under test and, unless `--allow-same-family`, of another model family; it runs only on a case with a rubric whose checks passed.
- **The judge is a cascade** (`src/quality/cascade.ts`): the programmatic checks decide first; then a strict judge (a pass stops there); where it fails the output a lenient judge is asked, and both failing is a fail. Where they differ, or the lenient one cannot answer, the run is a dispute: left ungraded for a person, counted on its own line ("DISPUTED"), and kept out of the pass rates. Each record names the stage that decided it (`decidedBy`).
- **One model, no fallback.** The run sits in a key scope (owner `eval-run`) naming the model for every role, so each production call path runs on it, no fallback provider is tried, and the spend is not the site's. A role the model is the site's model for runs at the reasoning effort the site sends for it (`SITE_EFFORTS`: luna at xhigh for prose and small, Terra at high for strong), so a luna run measures what production does; a role it is not the site's for keeps the effort the call site asks.
- **No world left behind, and only a run's own.** The agent targets (`agent.casting`, `agent.chronicler`, `agent.showrunner`) and the builder targets build a small world for each case-run in the dev database. Every world and book a run creates carries the run's mark (`world.eval_run`, `work.eval_run`: the run's unit, migration 0034), and `makeTargets` wraps every target (`cleaningUp`, `eval/runner/clean.ts`) so that the worlds the run made, with the entities, facts, operations, stories and reader worlds that depend on them, are removed when that run ends, pass, fail or throw, and its own books with them. Only rows that carry a mark are ever removed, and a run removes only the ids it made, so a world that is called like a fixture and was not made by a run is never touched (nothing is removed by name or slug); the `model_call` rows stay, as the report reads them. The runs of one eval are isolated from each other (the shared fixture book is ingested once, marked by the run that created it, and a run that loses the race for it reads it on its second try; a copy that was there before is not marked and not removed). `npm run eval:clean` removes the worlds and books that carry a mark and that a run that was killed left, a book once no world reads it. `eval`, `eval:clean`, `botrun`, `bot-run`, `optimize`, `villain`, `material`, `stress`, `bench` and `spike:llm` check their database first (`lockToLocalDatabase`, `src/db/local-only.ts`): they refuse a `DATABASE_URL` that is not on this machine, that equals `CLOUD_DATABASE_URL` or that names a managed database (neon.tech and the like), and lock the process, so no pool they or the service layer open later can be on another.
- **Ungraded is not passed.** A case with a rubric whose checks pass, run without `--judge`, is recorded as ungraded: not a pass, not a fail, kept out of every pass rate and reported on its own line ("UNGRADED"). Run again with `--judge` for its verdict.
- **Held-out cases** are left out unless `--held-out also|only`, and reported as one total, never case by case, unless `--show-held-out`.
- **`--dry-run`** lists what would run and makes no call; it needs no cap.
- **Runs** go to `<set>/runs/<label>.json`: the model, judge, prompt versions, spend, and every run of every case. A comparison pairs a case with itself, needs the same set version, runs per case and judge, pairs only cases with the same number of graded runs on both sides (a run stopped by the cap leaves fewer, and the report says which cases it left out), and reports improved, regressed and unchanged cases, the mean change and an exact sign test.

**What the `injection` set's writer cases are.** A prompt-level check: they run the writer's prompt (`telling.chapter`) on production's writer model and effort (`proseModel`), over the prose bench's synthetic context, through `streamProse`. They do not run `writeChapter`, so they do not exercise the story, the lease, recalled facts, the held-back and released paragraphs, the stock-phrase check, the continuation after a cut-off or the polish. They show whether the prompt obeys a planted instruction; they cannot show what a reader would be shown. Running the production path needs a test story in the database and is not built.

Not pinned: temperature and seed (the call layer sets neither), and the reasoning effort, which each production call sets for itself. The pass rate of a case is over its runs and its variance is the sample variance of pass or fail, so read a case with two or three runs as a hint.

Cost (estimates, not measured): every role runs on the one model passed, so give `story.choices` and `story.plan.leaks` the small model (`gpt-6-luna`), a cent or two per case-run. `injection` runs the planner, about $0.15 a run on `gpt-6.1-terra`, so three runs of the set is about $3 to $5; a `--max-usd` too low stops it part way and says so.
