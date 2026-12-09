# Engine A: foundations, agent harness and world access

Status: plan only, nothing changed. Part of "Book engine with an agent harness: overview and order". Needs nothing; everything else needs it.

## Why
Today every model call is single-shot (generateText with Output.object, or streamText); there are no tools, no tool loops and no agents (src/llm/call.ts, stream.ts). The story reads the world's live projection and only a sliver of it: profile, voice, top 40 characters, top 25 places (src/story/world.ts). The director and planner agents of later segments need a harness, cheap recovery, a pinned world, and tools that read the world the way MAI's state-gated retrieval says: as of a point, known to whom.

## Steps
- [ ] A1 Agent wrapper in src/agents/
- [ ] A2 Shared metering for every model call
- [ ] A3 Model-call cache as checkpoints
- [ ] A4 Pinned world versions and snapshots
- [ ] A5 Read-only world tools
- [ ] A6 Quick fixes: provider fallback, writer reasoning, cache breakpoints
- [ ] A7 Spike: queue time limit and crash resume
- [ ] A8 Docs: ARCHITECTURE.md corrections, PLAN.md decision row

## A1 Agent wrapper (src/agents/)
- run.ts: runAgent({ role, effort, instructions, tools, skills, output, maxSteps, stage, unit, signal }) wraps ToolLoopAgent from ai@7. stopWhen: [isStepCount(maxSteps), hasToolCall("submit")]. A final structured output. Per-step timeout; the abort signal passed through to sub-agents.
- At most about 6–8 tools visible per step (MAI: small and mid models degrade past 5–8); prepareStep turns tools on and off by phase.
- subagent.ts: asTool(agent, { summarize }) using toModelOutput, so a parent sees only the sub-agent's summary, never its transcript.
- skills.ts: a loadSkill(name) tool. The agent's instructions list each available skill's name and one-line description; the full SKILL.md loads on demand. Pack files are bundled at build (Workers have no filesystem); see Engine B.
- Sub-agent and tool outputs are wrapped as data (asData) before a parent reads them (Engine J, Prompt Infection).

## A2 Shared metering
Admit, reserve, record and charge are repeated today in call.ts, stream.ts and embed.ts. Pull them into src/llm/meter.ts and use it from every agent step as well, with new model_call stages per agent (agent-showrunner, agent-research, agent-continuity, agent-casting, agent-chronicler, agent-art).

## A3 Model-call cache as checkpoints
A wrapLanguageModel middleware looks up each request by hash in model_call before sending, which is callOrReuse (src/builder/extract/common.ts) moved down to the model layer. With tools that answer the same for the same view (A5), re-running a crashed agent reuses every finished step at no cost and continues from the first unfinished one.

## A4 Pinned world versions
- Migration 0019_world_pin.sql: story.world_seq bigint; table world_snapshot (world_id, seq, state jsonb, created_at), primary key (world_id, seq).
- A story pins to the world's latest version.publish seq, or the current seq if the world was never published.
- A snapshot is the reducer's state replayed to seq, written once, cached in memory per isolate. loadWorldMaterial and every tool read the snapshot, never the live projection. Closes the gap in docs/ARCHITECTURE.md ("a story records its world, not a published version").

## A5 Read-only world tools (src/agents/tools/world.ts)
Every tool takes a view { worldId, seq, asOf?: part address, knower?: entity id, readerWorldId? (Engine F) }, so its answer is the same for the same view. Output capped in characters; book text and world prose wrapped as data.
| Tool | Returns |
|---|---|
| world.search(query) | Meaning search (pgvector) over paragraphs and facts, with addresses |
| world.entity(id) | Name, aliases, sheet, status, age |
| world.facts({ about?, between? }) | Facts and claims with the part they hold for, and quotes |
| world.standing(a, b) | How one regards the other, moment by moment, up to asOf |
| world.timeline(from, to) | Events in story order |
| world.knowledge(who) | What someone knows, reveals or hides |
| world.material() | Tensions, entry points, rules, confirmed fixed facts |
| world.passages(addresses) | Book text |
asOf hides everything later in the book (the plan's "entry point" setting). knower filters facts and knowledge to what that character knows (needed for narrator reliability in Engine C and the reading page's who's who). Known caveat: open "is at" stays that never close (ARCHITECTURE.md) make "where is X now" unreliable until Engine I closes them; world.facts marks such facts as uncertain.

## A6 Quick fixes
- Story calls get the fallback provider: passing choice overrides tier in src/llm/call.ts:151, so story stages have none today (the "Chapter 1" titles after OpenAI timeouts, ARCHITECTURE.md:797).
- Think early, write fast (MAI, and PLAN.md's own rule): the chapter writer streams at high reasoning (src/story/telling/write.ts). Bench low and medium against high with the prose bench and blind judge; adopt the lowest that doesn't lose. Shortens the wait for the first paragraph.
- Explicit prompt-cache breakpoints for Anthropic transports after instructions and skills (none today; agent loops resend the prompt every step).

## A7 Spike
- Deploy a dummy queue job that runs up to 10 minutes; record the wall-clock limit of the queue consumer (wrangler.jsonc sets cpu_ms 120000 only) in docs/DEPLOY.md.
- Crash test: kill an agent mid-run, re-run, assert no new paid calls for steps already finished.
- Optional: try the AI SDK's sandboxed tool for a research sub-agent that writes one query script instead of ten tool rounds (MAI: NVIGI code agents). Keep only if it runs on Workers and saves calls.
- If the limit is under about 5 minutes: each queue message runs a few steps, then enqueues the next, resuming from the cache.

## A8 Docs
Correct docs/ARCHITECTURE.md where it is stale (lines 180, 309, 313, 630, 648, 662, the "not on main" table). Add PLAN.md decision rows: agents for decisions, packs as skills, pinned versions.

## Done when
Tests show each world tool answers the same for the same view; the fallback is covered in tests/llm-routing.test.ts; the crash test passes; the queue limit is recorded; npm run typecheck, npm run lint, npm test pass.

## Risks
Snapshots of a large world are a few MB of JSON: cache per isolate, load lazily. Cache hits hide real model changes: key the cache on model id and prompt version as callOrReuse already does.