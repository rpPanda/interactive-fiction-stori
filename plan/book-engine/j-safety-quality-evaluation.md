# Engine J: safety, quality and evaluation

Status: plan only, nothing changed. Part of "Book engine with an agent harness: overview and order". Runs alongside every segment; each item ships with the segment it guards.

## Why
Agents passing text to each other and a stored reader world open new paths for injection and drift (MAI: Prompt Infection, memory write gates). Longer books and many packs need testing that scales (INA: Randomtest; MAI: adversarial test gyms, cascaded graders).

## Steps
- [ ] J1 Text between models is data
- [ ] J2 Five check points, with an output check
- [ ] J3 Grading cascade
- [ ] J4 Villain test per genre pack
- [ ] J5 Recorded-call replay tests for agents
- [ ] J6 Monte Carlo and bot runs per pack and length
- [ ] J7 Post-run optimizer (development only)
- [ ] J8 Cost, latency and tracing gates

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

## Done when
Each segment's release names which J items it shipped and their results.