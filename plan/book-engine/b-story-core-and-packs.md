# Engine B: genre-neutral story core and packs

Status: built in phases 1 to 3 (B1 to B8 ticked below). Part of "Book engine with an agent harness: overview and order". Needs Engine A (agent wrapper for the planner, pack loader shares its skills tool).

Open at c94ad91: the romance planner's quality. Its first paid run (`eval/golden/story.plan.romance/runs/ph5.json`, gpt-6.1-terra) passed 4 of 24; the fix is on `build/ph6-romance`, not merged. The mystery and romance packs at version 2 carry the new chapter counts (`LENGTH_CHAPTERS` in `src/story/terms.ts`); stored stories keep version 1.

## Why
Mystery is built into about 40 places, not loaded from one file: the plan schema has culprit, clues.pointsTo and proofNeeded (src/story/plan.ts:221-236); the ending rule counts who was named, proof and costs (src/story/state.ts:163-184); the planner says "You plan one short mystery" (src/story/planner.ts:26); casting roles are culprit, false suspect and pressure (src/story/casting.ts:221-228); playbooks/mystery.ts holds only prompt notes. Every later segment assumes a genre-neutral plan.

## Steps
- [x] B1 Pack format, loader and build step
- [x] B2 Genre pack manifest
- [x] B3 Plan v3: threads and generic effects
- [x] B4 Rule language and the six rule stages
- [x] B5 Port the engine to threads
- [x] B6 Old plans through a converter; golden replay
- [x] B7 Mystery pack
- [x] B8 Romance pack (built in phase 3: packs/genre/romance@1, the generic planner form, tests; "done" waits for the phase-end paid run of eval/golden/story.plan.romance and the bot-run and judge)

## B1 Pack format
- A folder per pack: packs/<kind>/<id>@<version>/ with SKILL.md (frontmatter name and description, then prose for agents and the writer) and pack.json (checked by zod; the only place rules live).
- scripts/build-packs.ts checks every pack at build and generates src/packs/generated.ts (Workers have no filesystem at runtime).
- Kinds: genre (this segment), author (Engine C), look and image (Engine G).
- A story records { id, version } of every pack it used, so it replays.

## B2 Genre pack manifest
roles: [{ key, label, adultOnly, sparesLeads, canBeCanon, mustBeInvented, score }] (score as in Engine D).
threadKinds: [{ key, question, answerShape, revealKinds }].
shape: the story's topology (INA, Ashwell): branch-and-bottleneck (mystery), quest with floating modules (adventure), sorting-hat opening, loop-and-grow for series (Engine F).
lengths: { short, medium, novel } each a list of act shapes (purpose, chapter min and max).
toneRules: rules that darken the tone (0 shades hopeful, 1–2 bittersweet, 3+ dark).
offerRules: what every offer must include (replaces mystery-only checks in checkOffer).
stageRules: rules the pack adds at each of the six stages (B4).
spoilers: what is withheld until a thread resolves.
pacing: per length, which chapters tighten and which rest, and which are key chapters (Engine E uses the strong model there), and `chapterWords` and `scenes`: how long a chapter of a story written in scenes is (mystery 3,500 to 4,500 words, romance 4,000 to 5,000: the upper end of a conventional novel chapter) and how many scenes it has (three or four, of about 1,000 to 1,400 words; a pack without them has src/story/scenes.ts's default). `wordRanges` stays for the stories begun before scenes.
telling: the genre's favoured tellings and switches (several witnesses on one event for mystery; letters alternating with a narrator for epistolary romance), and its limits on sections per chapter and minimum section length (Engine C).
wordRanges, borderline examples for the planner, choice examples.
Pack-wide rules from INA's Wildermyth postmortem: never troll the reader; costs in proportion to the choice; frame choices as trade-offs, never traps.

## B3 Plan v3 (src/story/plan.ts)
Thread = { key, kind, question, answer (hidden), reveals: [{ key, text, meaning (hidden), pointsTo }], opensIn, resolvesIn, outcomes: [{ key, when: Rule, line }] }.
Action.effects = { reveals, flags, cost, names?: { thread, target }, standings?: [{ from, toward, axis, word }] }.
StoryPlan v3 = { genre: PackRef, telling, cast (role keys from the pack), threads, spine, acts, actions, endings, signature }.
Endings: a few ending passages read state to make many endings (INA, Midnight Letter): tone × each thread's outcome × an epilogue line per character met.

## B4 Rule language and stages (src/story/rules.ts)
- A closed zod union evaluated by pure code: all | any | not | named(thread, "answer" | "other" | "none") | revealed(thread, ≥n | "proof") | flag(key) | costs(≥n) | standing(a, b, axis, ≥word) | outcome(thread, key).
- Resolving a choice runs six ordered stages (INA, Inform 7): before, instead, check, carry out, after, report. Core code supplies carry out; packs add rules at the other stages (romance adds a check that a love interest is an adult; mystery adds an after that records a clue found). This is how packs extend behaviour without code changes.

## B5 Port to threads
| File | Change |
|---|---|
| state.ts | reckoning evaluates the pack's toneRules; choice resolution runs the six stages |
| director.ts | withholds a thread's answer until its resolving act; ending items from thread outcomes; a brief may hold sections, each with its own teller, author and form (Engine C) |
| headless.ts, leaks.ts | spoiler checks cover every thread's answer and reveal meanings |
| telling/choices.ts | checkOffer uses the pack's offerRules |
| casting.ts | roles from the pack |
| planner.ts | prompt built from the pack's SKILL.md, roles, shape and borderline examples |
| telling/context.ts, grade.ts, cover.ts, bots.ts, titles.ts | read the genre from the plan's pack, not MYSTERY |
| app/w/[world]/page.tsx, lib/catalogue.ts, app/globals.css | genre names and band colours from packs |
checkPlan gains the read-without-write lint (INA, Quicktest): a condition that reads a flag or reveal no action sets is an error.

## B6 Old plans and the golden test
- fromV2(plan) turns culprit, clues and proofNeeded into one whodunit thread. Stored version-2 logs read through it and are never rewritten.
- Export stored version-2 stories and pool plans to fixtures. For every route through every plan, the old and new engines must produce byte-identical briefs, offer-check results and endings.

## B7 Mystery pack
packs/genre/mystery@1: today's playbooks/mystery.ts plus the planner's mystery rules, moved into the format. No change in what readers get (B6 proves it).

## B8 Romance pack (proves the core is generic)
Thread kind will-they: the answer is the obstacle; reveals are moments of understanding; tone rules read the affection and trust standings (words, never numbers). Roles: love interest (adultOnly, checked in code), rival, obstacle. Done when plan-pool makes 5 Pride and Prejudice romance plans that pass every check, bot-run reads each to its end, and the blind prose judge rates them no worse than the mystery baseline.

## Done when
The golden test passes; npm test, typecheck, lint; bot-run on 5 mystery and 5 romance plans.

## Risks
The refactor changes stories that read well today: the golden test lands before anything else. Pack rules grow into a programming language: keep the rule union closed; a new rule kind is a code change with tests.