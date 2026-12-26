# Why these decisions were made

Evidence for the [AR work orders](cards.md). Repository observations refer to `3a1ceeb`; verify them on the execution base. A cited paper motivates a test. It does not establish the result for ifstori. External product references describe public features only. Scheduling, capacity, card boundaries and engineering acceptance criteria are recommendations for this plan unless identified as settled owner decisions.

## D01 — preserve the modular monolith and authoritative application state

[Architecture](../../docs/ARCHITECTURE.md), [world projection](../../src/world/projection.ts), [story store](../../src/story/store.ts), [state](../../src/story/state.ts) and [headless exploration](../../src/story/headless.ts) show typed operations, replay, deterministic action selection and route checks. These are valuable guarantees for a small team. Keep PostgreSQL and the current runtime. Move a responsibility only when a card has demonstrated competing ownership or a measured bottleneck. Defer service splits, graph databases, Kafka and autonomous agent societies.

## D02 — mandatory checks before new publication

[Writer](../../src/story/telling/write.ts#L299) distinguishes held and live chapters. [Opening preparation](../../src/story/shelf.ts#L134), [requested openings](../../src/story/service.ts#L539) and [author candidates](../../src/story/author-story.ts#L286) follow different paths. A claim can return nothing; completion is a separate fact. [Existing tests](../../tests/story-checks-write.test.ts#L540) deliberately preserve live text after review. The gap is a source-level risk, not a confirmed production incident. Require A1's reproduction. Pre-release waiting may increase; D3 measures it. The [NIST generative AI profile](https://www.nist.gov/publications/artificial-intelligence-risk-management-framework-generative-artificial-intelligence) supports explicit risk ownership and measurement; the exact release rules are product decisions.

## D03 — durable background progress

[Dispatch](../../src/work/index.ts#L78), [consumer](../../cloudflare/worker.ts#L85), [queue settings](../../wrangler.jsonc#L35), [builder](../../src/builder/job/runner.ts) and [operating limits](../../docs/DEPLOY.md#known-limits-from-review-not-fixed) explain the gap between accepted work, queue send and browser-assisted recovery. Existing [resumption tests](../../tests/queue-resume.test.ts) demonstrate useful checkpoint behavior. [Cloudflare delivery guarantees](https://developers.cloudflare.com/queues/reference/delivery-guarantees/), [dead-letter queues](https://developers.cloudflare.com/queues/configuration/dead-letter-queues/) and [AWS transactional outbox guidance](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html) inform A4–A8. Prefer existing job records; add an outbox only where no durable intent exists. A DB transaction cannot guarantee exactly-once external billing.

## D04 — version-matched evaluation

[Golden methodology](../../eval/golden/README.md), [rating run](../../eval/golden/check.rating/runs/ph4-luna.json), [current output check](../../src/story/checks/output.ts#L61), [showrunner run](../../eval/golden/agent.showrunner/runs/ph6.json) and [choice run](../../eval/golden/story.choices/runs/ph6.json). At review, rating evidence was v1 versus code v2. Showrunner recorded 9 passes across 20 runs with 8 errors; choice wording recorded 27 passes across 31 runs and 2 ungraded. Those counts do not reveal causes. Historical data and development splits cannot approve current model changes. Keep split labels, stop reasons and missing results explicit.

## D05 — separate hard constraints, continuity and style

[Repair](../../src/story/memory/repair.ts#L129), [route consistency](../../src/story/telling/gate.ts), [output validation](../../src/story/checks/output.ts) and [check report](../../scripts/checks-report.ts) show distinct controls. An unavailable consistency check or an unsuccessful edit can leave the text unchanged. Preserve availability for editorial matters, expose uncertainty and reserve mandatory holds for defined constraints. Any extension of blocking policy needs a measured impact and owner agreement.

## D06 — test plan adherence and callbacks before expanding planning

[Re3, EMNLP 2022](https://aclanthology.org/2022.emnlp-main.296/) and [DOC, ACL 2023](https://arxiv.org/abs/2212.10077) study planning, control and revision for long-form generation. They motivate testing whether the [director](../../src/story/director.ts) and [writer context](../../src/story/telling/context.ts) carry the intended beats into prose. The studies do not establish interactive reader satisfaction. Prefer a paired route experiment and small change before new persistent memory structures.

## D07 — preserve character-specific knowledge and inspect context

[BOOKWORLD, ACL 2025](https://aclanthology.org/2025.acl-long.773/) motivates testing source-grounded characters. [Lost in the Middle, TACL 2024](https://aclanthology.org/2024.tacl-1.9/) motivates testing information placement and retrieval. [AI Dungeon's memory guide](https://help.aidungeon.com/faq/the-memory-system) documents memory components and a context viewer; [NovelAI's Lorebook](https://docs.novelai.net/en/text/lorebook/) documents contextual lore. Use existing [claims](../../tests/story-telling-claims.test.ts), [recall](../../src/story/memory/recall.ts) and [world tools](../../src/agents/tools/world.ts). Show what was selected to evaluators first. Keep private knowledge and spoilers out of reader views.

## D08 — evaluate claim support separately from quotation matching

[ALCE, EMNLP 2023](https://aclanthology.org/2023.emnlp-main.398/) and [fine-grained citation evaluation, INLG 2024](https://aclanthology.org/2024.inlg-main.35/) concern grounded generation, not this specific extraction pipeline. [Fact extraction](../../src/builder/facts/run.ts#L78) and [support judgments](../../src/builder/facts/prompt.ts#L151) already use evidence. Measure recall and temporal/knowledge correctness independently. [Semantic retrieval](../../src/agents/tools/world.ts#L695) has explicit scope restrictions. Keep real embedding traffic disabled pending evidence and a privacy decision.

## D09 — distinguish reachable paths from perceptible consequences

[Distinct consequences](../../src/story/state.ts#L617), [state exploration](../../src/story/headless.ts) and the [existing choice rubric plan](../roadmap-next/phase2-3.md#p3-03a--choice-consequences-rubric-and-inventory-no-spend) are the starting point. [Ink](https://github.com/inkle/ink/blob/master/Documentation/WritingWithInk.md) documents conditional choices and visit tracking. [ChoiceScript](https://www.choiceofgames.com/make-your-own-games/testing-choicescript-games-automatically/) combines systematic and randomized testing. Neither proves perceived agency. The [AIIDE agency study](https://ojs.aaai.org/index.php/AIIDE/article/download/12716/12564/16233) was only available through an excerpt during review; treat it as a lead. Human comparison is required for literary claims.

## D10 — preserve the difference between financial caps and fair use

[Reader daily share](../../src/story/service.ts#L249), [site reservations](../../src/llm/spend.ts#L141), [run budgets](../../src/llm/budget.ts) and [payer selection](../../src/keys/run.ts) operate at different scopes. The share intentionally uses settled spend, allowing a first request whose reservation exceeds the allowance. Changing that rule could prevent starts. D1 establishes the trade-off; D2 needs an explicit policy. Configured dollar values are not observed spending.

## D11 — measure wait and waste together

[Reading report](../../src/story/reading-report.ts), [cost report](../../src/story/cost-report.ts), [measurement policy](../../docs/MEASUREMENT.md), [polling](../../app/t/%5Bslug%5D/read/Reader.tsx#L1019) and [settled S8/S11 decisions](../roadmap-next/phase4-5.md) support the existing median, p95, cohort and write-ahead definitions. Browser scheduling is a potential concurrency issue requiring reproduction. D5's projections remain estimates until tested on real, authorized data.

## D12 — replay compatibility and privacy

[Stored snapshots](../../src/world/snapshot.ts#L121) read serialized state, while [story operations](../../src/story/store.ts) track schema versions. [Snapshot tests](../../tests/world-snapshot.test.ts), [retention](../../src/privacy/retention.ts) and [erasure tests](../../tests/account-erasure.test.ts) define important prior behavior. Preserve pins, deleted data boundaries and retained anonymized accounting. Rebuilding an old snapshot under different semantics could change an existing edition.

## D13 — prove recovery of the application

The [17 December drill](../../docs/DEPLOY.md#cloud-drill-record--17-december-2026) recorded a database recovery exercise and explicit gaps in media, queue, routing and service restoration. [AWS disaster recovery white paper: testing](https://docs.aws.amazon.com/whitepapers/latest/disaster-recovery-workloads-on-aws/testing-disaster-recovery.html) informs the rehearsal method. The operator controls access and live recovery decisions. Existing recovery targets and accepted risks take precedence.

## D14 — preserve earlier owner decisions

[Newer lead decisions](../roadmap-next/phase2-3.md), [settled S1/S2](../roadmap-next/phase4-5.md) and [execution guardrails](../roadmap/EXECUTION.md) establish reviewer pairing, isolation and the five-person gate. These supersede conflicting older thresholds for that pilot. The gate applies to the original roadmap's named work. It is not a universal statistical threshold. No budget, deployment or invitation permission transfers to AR.
