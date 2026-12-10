# Engine I: world builder additions

Status: I1 to I5 built (phase 5). The stages have not run on a real book. Their golden sets ran on the paid models: builder.situations passed 15 of 15 runs (3 ungraded, no judge), builder.seeds passed 12 of 18 (`eval/golden/*/runs/ph5.json`). See docs/ARCHITECTURE.md, "Native situations, story seeds and judged standings". Part of "Book engine with an agent harness: overview and order". Needs Engine A (world tools, snapshots).

## Why
The director needs richer and more reliable material than the world gives today, and the research points at four things the builder can mine offline at no cost to readers.

## Steps
- [x] I1 Close stays (departures)
- [x] I2 Native situations, compiled offline
- [x] I3 Story sifting for seeds
- [x] I4 Curated name lists
- [x] I5 Structured standings for major pairs

## I1 Close stays
The builder's open item (docs/ARCHITECTURE.md): "is at" and "lives at" facts never end when someone leaves the page, so "where is X now" can't be trusted. The facts prompt proposes the departures it reads; the merge treats a house and the place it is in as one home; an event placing someone elsewhere closes their old stay. Needed by world tools' asOf answers.

## I2 Native situations (MAI: Adaptive Narrative Strategy; plan/world-creator.md W3)
A builder stage that compiles the book's recurring scenes (the Baker Street consultation, the ball, the letter read aloud) into scene templates: setting, who is usually present, the shape of the scene, cited passages. Logged as world operations like everything else; reviewed on the Material page. The director's storylet library uses them (Engine E3).

## I3 Story sifting (INA: Felt)
An agent sifts the world's events, facts, claims and tensions for dramatic patterns (a debt plus a secret plus a rival) and proposes story seeds as reviewable material. The pool planner and the "what to read next" step (Engine F7) draw on them.

## I4 Name lists (INA: Wildermyth, "cheat with curated name lists")
Period-correct given names and surnames mined from the book's text, by class where the book shows it, stored on the world. Invented characters take names from the list; repeats are already checked (src/story/recent.ts).

## I5 Standings for major pairs
The held W3 extra (ARCHITECTURE.md): a reviewable standing per major pair judged from the whole run of moments, so stories don't read only the latest word.

## Done when
Answer-key recall for stays improves on both worlds (eval/fact-keys); native situations and seeds reviewed on the Material page; name lists used by the planner in a bot-run.