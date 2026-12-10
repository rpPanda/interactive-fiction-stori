# Extending ifstori

ifstori is designed so a new genre can often be added as data and craft guidance, without writing a separate story engine. A genre pack defines the roles, story threads, lengths, pacing, choices, ending rules and checks that the existing planner and story engine use. The pack schema is checked at build time; it is not an unrestricted plugin API.

## Add a genre

1. **Start with the story contract.** Write down the genre's central question, what must stay true on every route, how choices affect later chapters, and what makes each ending feel earned. Reuse the existing story and world concepts where possible.
2. **Add a versioned pack.** Create `packs/genre/<id>@1/pack.json` and `SKILL.md`, following an existing genre such as [`romance@2`](../packs/genre/romance@2/pack.json). `pack.json` is the machine-checked definition; `SKILL.md` explains the craft to the model. The strict shape and cross-field checks are in [`src/packs/schema.ts`](../src/packs/schema.ts).
3. **Build and check it.** Run `npm run packs` to validate all packs and regenerate the checked-in pack and genre metadata. Review and commit those generated changes with the source pack. `npm run packs -- --check` verifies generated files are up to date.
4. **Test what makes this genre distinct.** Add or extend tests for its plan and runtime constraints, including route reachability, ending outcomes, roles, and any safety or continuity rules. Existing genre behavior is mostly shared, but a pack can expose assumptions that the current code does not support.
5. **Add a golden set.** Add cases under `eval/golden/story.plan.<id>/set.json` that cover ordinary requests, difficult edge cases, adversarial inputs, and held-out cases. Prefer code checks for properties the product can decide exactly; reserve judge rubrics for qualities that need interpretation. Change the set version when inputs or checks change.
6. **Run, inspect, and read stories.** Run several samples per case against a pinned model, compare like-for-like results, inspect failures, and read complete generated stories on more than one world. A passing plan does not prove the prose is good or that the whole reader experience works.

The existing golden-set guide documents the command-line options, spending caps, held-out cases, grading cascade, comparison rules and limitations: [Evaluation methods](../eval/golden/README.md). The checked-in [prose benchmark verdict](../eval/prose-bench/verdict-2026-12-09.md) is a separate example of blind, side-by-side writing evaluation.

## Work required

This assumes the feature stays within the current architecture. The work includes implementation, tests, evaluation cases and review, not just writing a prompt.

| Scope | Work required |
| --- | --- |
| Tune an existing genre | Revise its pack guidance or values, add regression cases, run checks and read sample stories. |
| Add a genre using existing engine concepts | Define and validate the pack, write its craft guide, add focused tests and golden cases, then run and tune model evaluations. Iteration on the story shape is the main uncertainty. |
| Add a capability the pack format or engine cannot express | Extend schemas or story state, prompts and checks; update affected UI and persistence if needed; add migrations only if the data model changes; then add tests and evals. The scope can grow if the capability changes reader-visible behavior. |

The second row is the likely path for a new genre that fits today's model: genres are discovered from the pack catalogue, so adding one does not normally require a new genre registry. A genre that needs new state transitions, a new kind of choice, or new reader controls is not pack-only work.

## How to read the eval evidence

The eval suite is a collection of targeted checks, not a single product-quality score:

- **Automated tests** protect deterministic behavior and contracts.
- **Golden sets** run representative and adversarial cases through a production target. Programmatic checks grade exact properties; optional judges grade narrow qualitative rubrics. Runs record the model, prompt versions, spend and per-case outcomes.
- **Held-out cases** reduce tuning to the visible examples, but they are only useful when kept out of iteration.
- **Blind model-judged prose benchmarks and manual reading** assess qualities that structured plan checks cannot establish.

Results are evidence about the cases and model settings that were actually run. The fixtures are not production traffic, model outputs vary, and an incomplete or ungraded run is not a pass. In particular, the checked-in `story.plan.romance` `ph6` run is explicitly capped and incomplete; use the run artifacts and the golden-set guide for current status rather than treating one pass rate as a product guarantee.

For a comparable before/after run, use the same set version, model, judge, and number of runs per case, then pair the saved results:

```sh
npm run eval -- --set story.plan.romance --model openai/gpt-6.1-terra --runs 3 --max-usd 10 --label before
# Make the change, then repeat with --label after and an appropriate cap.
npm run eval -- --compare eval/golden/story.plan.romance/runs/before.json eval/golden/story.plan.romance/runs/after.json
```

Use the repository's configured, priced models and a cap appropriate to the set. Eval runs use the local development database; see the golden-set guide before running paid evaluations.
