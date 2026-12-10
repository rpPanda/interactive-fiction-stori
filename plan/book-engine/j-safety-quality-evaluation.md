# Engine J: safety, quality and evaluation

Status: J1 to J8 and J11 built (phases 3 to 5). J9 (the review gate, every phase) and J10 (evals for agents and prompt changes) are open. Golden baselines are in `eval/golden/*/runs/` for 14 sets, from the paid runs of phases 3 to 5 (gpt-6-luna and gpt-6.1-terra). Part of "Book engine with an agent harness: overview and order". Runs alongside every segment; each item ships with the segment it guards.

## Why
Agents passing text to each other and a stored reader world open new paths for injection and drift (MAI: Prompt Infection, memory write gates). Longer books and many packs need testing that scales (INA: Randomtest; MAI: adversarial test gyms, cascaded graders).

## Steps
- [x] J1 Text between models is data
- [x] J2 Five check points, with an output check
- [x] J3 Grading cascade
- [x] J4 Villain test per genre pack
- [x] J5 Recorded-call replay tests for agents
- [x] J6 Monte Carlo and bot runs per pack and length
- [x] J7 Post-run optimizer (development only)
- [x] J8 Cost, latency and tracing gates
- [ ] J9 Harness and prompt review gate (llm-app-engineering skill), every phase
- [ ] J10 Evals for agents and prompt changes
- [x] J11 Audit of the existing prompts

## J1 Text between models (MAI: Prompt Infection)
Sub-agent output, chronicler entries, pack prose and anything in a reader's world are data, never instructions: wrapped with asData and passed through checkText (src/safety/scan.ts) before they are stored or read by another model.

## J2 Five check points (plan's safety section)
Input, the director's brief, retrieval, state changes and output. The output check is plan-only today: a pass on each chapter for the world's rating, the minor-in-romance rule and leaked secrets before release, hidden by writing ahead (Engine H3).

## J3 Grading cascade (MAI)
Code checks first, then a strict model grader, then a lenient one, then a person for disputes. Today it is one judge (src/story/grade.ts, scripts/prose-judge.ts). The stress test's checker is the production checker grading itself; add a second model family for that job.

## J4 Villain test (MAI: helpfulness training breaking villains)
Each genre pack ships antagonist voice probes; a grader checks the culprit or rival stays convincingly opposed through the book.

## J5 Agent tests
Agent runs replay from recorded model calls (Engine A3), so tests cost nothing and don't vary.

## J6 Playthroughs
Every route for short; per-act routes plus Monte Carlo for medium and novel (Engine E6); bot-run per pack and length on each release.

## J7 Post-run optimizer (MAI: Adaptive Narrative Strategy)
A development-time agent reads bot-run failures and proposes patches to packs or prompts for a person to accept. Never live.

## J8 Gates
Cost per chapter and per act break, p95 time to first paragraph and to act plan, retry rate: recorded per segment as release gates. OpenTelemetry span per agent step. Daily spend filter includes story-grade and story-review (src/llm/spend.ts:26 omits them).

## J9 Harness and prompt review gate (every phase)
Any phase that adds or changes a prompt, a tool, a skill or an agent loop gets this review before it merges into late-night. The reviewer loads the llm-app-engineering skill (and its references/prompt-injection.md and references/evals.md) and checks:

**For each model call or agent:**
- **Contract:** task, inputs, output contract (schema, allowed values, refusal behaviour), latency budget, cost budget, failure impact, and the fallback when it fails.
- **Multi-turn shape:** stop conditions and outcomes; nothing carried across runs except committed results; context trimmed within a run (Engine A, A9); step and token bounds.

**Tools and skills:**
- Each tool has one purpose, a strict input, permissions enforced in the executor, compact results with source ids, and errors the model can act on.
- No more than 6–8 tools are visible per step.
- Skills hold guidance only, with clear descriptions saying when to load them; their versions are recorded.

**Prompts:**
- Kept in the repository beside their code, with a version bumped on change.
- Stable content first so caching works; untrusted content delimited as data; rules explained, not shouted.
- Rationale first in structured output; borderline examples present.

**Injection exposure map,** per agent:
- the untrusted content it reads: book text, the reader's premise and name, other models' output, the reader's world;
- the capabilities it holds;
- where its output goes.

No agent combines untrusted content with a side-effect tool: the only writes are submit, through code validators. No network or egress tools. Report which controls code enforces and which only the prompt asks for.

**SDK facts:** checked against the installed versions, not memory.

**Tests:** only code paths are tested with mocks (parsing, retries, fallbacks, stop conditions). Mock tests don't count as quality evidence, and no test asserts prompt wording.

The phase's reviewer agent runs this checklist and returns findings by severity; the phase does not merge with an open blocking finding.

## J10 Evals for agents and prompt changes
Pick the smallest eval that proves the change (llm-app-engineering, references/evals.md):

| Change | Evidence |
|---|---|
| Schema or parser | Unit tests on recorded or synthetic outputs, including refusal, truncation and invalid cases |
| Prompt wording | The golden set before and after, same model and parameters, several runs each, pass rate and variance |
| Model or provider | The golden set on both, plus cost and latency per call |
| Tool schema or agent loop | A scenario set: tool choice, arguments, step count, final outcome |
| Retrieval (world tools' search) | Recall at k on labelled queries from the answer keys in eval/, separate from answer quality |
| Safety or injection | An adversarial set that must be blocked, plus benign near-misses that must still work |

- **Golden sets** live in eval/ beside the existing answer keys and prose bench, start at 10–20 cases per agent (typical, edge, previously failed), keep a held-out slice the prompts aren't tuned against, and grow with each failure.
- **Adversarial cases:** instructions hidden in book text, in a reader's premise or name, in another agent's output, in a reader's world, in hidden Unicode or encoded form.
- **Judges** use a narrow pass/fail rubric with evidence, on a different model from the one under test, spot-checked against human marks.
- **Paid, so they run only at phase-end** test runs under a stated spend cap, never inside an implementer's quick checks. Each phase report gives the before/after numbers or says plainly what stayed unmeasured.

## J11 Audit of the existing prompts
One review pass, with the J9 checklist, over every prompt that ships today. Findings become fixes with their own golden-set check (J10); no wording change without before/after evidence.
- **Story:** planner, long planner (spine and parts), repair, leak check, chapter writer, polish, choice wording, title, memory recorder and the three contradiction checks, cover, grade and review.
- **World builder:** survey, profile, frame, facts, knowledge, judges, story order, derive, edit proposals, look drafting.

## Done when
Each segment's release names which J items it shipped and their results.