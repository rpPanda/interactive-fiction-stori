# Engine E: the director and longer books

Status: built in phases 4 and 5 (E1 to E8 ticked). E9 (novel) is open: the novel length is built, but its gate, the paid bot run, is not run. Part of "Book engine with an agent harness: overview and order". Part 1 needs Engine B; parts 2–3 need B and D.

Not yet measured: the act-break timings and costs, and the ten-story medium run that the gate needs. The repository holds no bot-run report (`eval/botruns` is absent).

## Why
The director is a template today: briefFor (src/story/director.ts) turns a pre-made plan into a brief. A plan that holds every branch can't grow to 20 chapters, so only the short length exists (planner.ts:193 forces short). plan/story-creator.md's director (gates, arcs, beat pool, pacing, cooldowns, canon handling, re-planning) is unbuilt. MAI's fast-and-slow split fits: the chapter brief stays fast code; a showrunner agent re-plans slowly at act breaks.

## Steps
- [x] E1 Chapter director upgrades in code (salience callbacks, cooldowns, pacing; sections are Engine C's)
- [x] E2 Spine and acts in the plan; new story operations (phase 5: `plan.spine`, `act.plan` and `gate.open` at schema version 4, the ledger rebuilt on replay; asks of medium and novel length only, the shelf waits on the paid bot run)
- [x] E3 Storylet library
- [x] E4 Showrunner agent and sub-agents (phase 4; on for custom and reader-world asks of medium/novel length, default shelf waits: the paid agent.showrunner eval passed 8 of 30 runs on gpt-6.1-terra, and the fix is on build/ph6-showrunner, not merged)
- [x] E5 Timing at act breaks (phase 5: the work item, the act-break run on the strong model at high effort with a 12-step, 180-second deadline, openings written ahead for every break choice, `StoryView.actBreak`; times and cost per act break not yet measured: no bot-run report is in the repository)
- [x] E6 Monte Carlo playthroughs and per-act checks (per part: `walkParts`; `spineProblems` in `planningProblems`)
- [x] E7 Live repair of contradictions (a chapter written ahead is held until checked and repaired once)
- [x] E8 Medium length (owner, 10 December: about 7 chapters in 2 or 3 acts; the counts apply to new plans, stored ones keep theirs)
- [ ] E9 Novel length (about 12 chapters in 4 acts, 5 at most: behind the same path, the shelf default as today until the paid bot run)

## E1 Chapter director, still code (ships after B, no agents)
- Salience-scored callbacks (INA: Valve rule database, Hades): today the brief adds a callback for every earlier choice every chapter. Instead score candidates by specificity (who is on stage, the place, the open thread), sort into tiers (essential plot, specific reaction, general colour), never repeat one, and take the top few. Bonds the same way.
- Cooldowns per kind of beat and per memory (plan/story-creator.md).
- The pack's pacing profile reaches the brief as pace (tighten or rest); key chapters use the strong model.
- Sections: the brief can split a chapter into sections, each with its own teller (protagonist, cast, third party, chronicler or frame), author voice and form, as the plan or act plan places them; code checks presence, knowledge and the pack's limits (Engine C, C2 and C8).

## Decisions of 10 December (owner)
- Longer books are re-planned at each act break (the original plan), and the director steers toward the author's intentions (`world.controls.intentions`: their words, and a note and a pace for each act). Intentions are read at the story's pin as data (wrapped, scanned with checkText); the showrunner and its continuity check read the words, the chapter director's pace reads only the closed `build` or `ease` of an act; nothing in them changes what code checks.
- The act-break showrunner stays on the strong role at high effort (`ACT_BREAK` in src/story/showrunner/acts.ts, one place to change it; the sub-agents stay small); each run records its role, effort and model. The reader should almost never wait: the run starts when the reader chooses their way into the act's last chapter, has 12 steps, 180 seconds (a step 60) and $0.30, then the part planner stands in: one call and its repair, and up to two spoiler checks, so the whole try has 560 seconds at most (ACT_DEADLINE_SECONDS in src/story/showrunner/work.ts; the three act plans measured in the bot data took 161 to 266 seconds; first paid run, 10 December: the draft step of a whole act takes 83 seconds, 110 at most, which the first 60-second step limit cut off), and the opening of every choice at the break is written ahead as soon as the act plan lands. `story_act_plan` holds the work item and its times (queued, planned, chosen, opened); `StoryView.actBreak` says `planning` or `writing` and since when.
- Chapters per length for new plans: short 4, medium 7 (6 to 8), novel 12 (11 to 14); acts: a medium story 2 or 3, a novel 4 (5 at most). Stored plans keep their counts (3, 9 to 11, 18 to 22) and checks accept both; the genre packs (version 1) still say the old counts, to be raised in a pack version of their own.

## E2 Spine and acts
- StoryPlan.spine: each act's purpose, chapter min and max, threads opened and closed, and the condition that ends it (checked by code). acts[i].detail is filled only for the current and next act. Short stories keep today's whole plan with every route played.
- Story operations at schema version 3: act.plan (the next act's detail, with one opening per choice offered at the act break), gate.open, and a ledger of open threads built on replay. In the last act no thread may open and every open one must close.

## E3 Storylet library (INA: QBN, Suzerain, StoryAssembler)
Packs ship beat templates (content, conditions, effects); the world supplies native situations (Engine I). The showrunner fills them toward the act's goals, the way StoryAssembler plans toward its story spec. Anchored to acts, so the pool is neither sparse early nor crowded late. Each chapter: stay in a scene, advance to a book scene, or bridge back toward canon without breaking a fixed fact (MAI: Adaptive Narrative Strategy).

## E4 Showrunner (src/story/showrunner/, strong model)
- One point of decision (MAI: Project Sid's controller): sub-agents only propose; only the showrunner submits.
- Instructions: genre and author packs' SKILL.md, loaded with loadSkill.
- Tools (at most about 6 visible): world.* (pinned, asOf the entry point, the reader's world from Engine F); story.state (threads, reveals, costs, flags, ledger); story.recall (facts recorded from chapters); research (sub-agent, small model, returns a dossier); continuity (sub-agent, small model: checks a proposal against story facts, confirmed fixed facts, hard rules and D6); art (sub-agent, Engine G: proposes the act's visual brief); proposeAct (runs checkAct, plays the act's routes, the spoiler check, the ledger rules, and returns problems); submitAct.
- Built to the harness contract (Engine A, A9): a multi-step run that rebuilds its context from state; tools with views fixed by the run, not the model; skills for guidance, rules in pack.json; a versioned prompt; a defined fallback for every stop (the non-agent part planner in src/story/planner-long.ts). Reviewed with J9; a scenario eval set (J10) before it plans for readers.
- The act plan places tellings: which chapters or sections a third party, a chronicler or a document tells, and who witnessed what, so the knowledge check can hold (Engine C).
- Deferred, not built: the visual brief. The `art` sub-agent above and the showrunner committing a part's brief with its plan are a later step (after G6's art sub-agent exists). The showrunner built for phase 4 (src/story/showrunner) plans one part of a longer story ahead of reading, has no art tool, and its answer has no brief; G6's schema and draw path (src/art/brief.ts) stand ready for it. Until then pictures are drawn as they are today, not from a plan.
- Limits: at most 25 steps, $0.40, 8 minutes, a step 3 minutes and 16,000 tokens; the run's cap is spent by what its steps cost and a run passes it by one step at most (the budget above it is held to every step's worst case); stage agent-showrunner. Story start: three premises with back-cover lines for custom settings; shelf titles stay the premises for defaults.

## E5 Timing
play.ts queues the showrunner when the reader picks the choice into an act's last chapter. Their act-break choice selects an opening already planned; that chapter is written ahead as now. If not ready, storyView gains a pending state and the reading page shows the interlude ("Reading page UI upgrade", UI-6).

## E6 Checks for long books
Playing every route works only for 3 chapters. Per act: every route through the act. Across the spine: thousands of random playthroughs (INA: Randomtest's 10,000) reporting how often each branch, ending and thread outcome is reached; a tone or thread outcome no run reaches fails.

## E7 Live repair
At 10–20 chapters unrepaired contradictions add up. A flagged chapter gets one repair attempt (src/story/memory/repair.ts, offline-only today) before release, hidden by writing ahead.

## E8, E9 Lengths
Medium (3–4 acts) first, then novel (5–6 acts with arcs inside them, closed by exit conditions code checks).

## Done when
Ten medium stories through bot-run with a realistic reading time per chapter and no interlude waits; cost per act and p95 run time recorded as release gates; tests replayed from recorded model calls are deterministic.

## Risks
Agent loops cost more and resend the prompt each step: step caps, small sub-agents, cache breakpoints (Engine A). Longer stories lose the every-route guarantee: per-act routes plus Monte Carlo plus the ledger rule.