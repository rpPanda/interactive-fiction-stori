---
version: 1
slug: "app-worlds-page-tsx"
primary_target: "app/worlds/page.tsx"
related_targets: ["app/worlds/[worldId]/page.tsx","app/worlds/[worldId]/entities/[entityId]/page.tsx","app/worlds/[worldId]/report/page.tsx","app/works/[slug]/[division]/page.tsx"]
---

# The world builder

## Scope and mode
The builder's viewer: worlds list, a world's presence map (cast, places, factions, items), an entity, the chapter reader, the build report. Mode: Operate. Out: the reader's book, the way in, app/t, the reading page. Shape covers the whole builder; the build covers today's read-only routes. W2's Timeline and Review join the masthead when they exist, never before. Editing round (confirmed by the owner, 9 December 2026; full brief in plan/world-builder-build.md): entity edits in place on the entity page, a Profile tab (world profile and voice, each line with passages), Proposals (instruction-driven changes accepted one at a time) and History (every edit, with Undo) join Map and Report in the masthead; an instruction field on every builder page. Forms are ruled rows, never boxes or pop-ups; before and after as two lines, the old struck through; accept and reject are words, not colours. Editing appears only where the server switches it on; elsewhere the builder is read-only. A relationship view follows with W2.

## Audience and job
The person building a world (the owner first), at a laptop, checking what the builder extracted from a book and, from W2, correcting it. Every page answers: is this right, and where in the book does it come from? Phone is fully usable, not first.

## Proof and content
Real data only: The Adventures of Sherlock Holmes (12 stories, ~119 characters, ~209 places) and Pride and Prejudice (61 chapters, ~67 characters). Ranges: 4 to 210 names, 12 to 61 columns, mentions 1 to ~460.

## Constraints
Imprint house: Schibsted Grotesk only, ink, square corners, rules not boxes. Builder room: a lighter cool proof-sheet ground (not greyboard, not cream), no hue anywhere, amount as ink density, status as ink marks with a legend, fixed rem scale, tabular figures. Chart is a real table, cells labelled, arrow-key movement, sticky header and names, cell pitch at least 24px, selection in the URL. Loading is an empty ruled grid, no spinners. Not found stays 200 with noindex (streamed shell). No dependency changes expected.

## Settled at the finish review
Ground #ebece8, ink steps at 30/46/74/100% ink, four drawn status glyphs; recorded in DESIGN.md's builder section.

## Direction contract
THESIS: A world is a chart of who is named where across the whole book; every inked cell opens its passages. It refuses the category default of an entity list with detail pages, where the book's shape is invisible.

OWN-WORLD: Proof-sheet ground, ink rules and ink-density squares, one grotesque face at product density, tabular numerals, square everything, ink-mark glyphs for status, a hairline grid that reads as printed ruling. No hue, no cards, no shadow.

STORY: The builder sees a book's whole cast at once, spots who arrives where and what looks wrong (a solid bar that should be two people, a name that never appears), opens the passages behind any cell, and trusts or questions the extraction.

FIRST VIEWPORT: Thin masthead (mark, "World builder", world name, books, counts, Map and Report). Kind tabs below. The chart fills the width: names down the left in order of first appearance, chapter numerals across the top, ink cells in four steps, status marks in a gutter. The passages panel opens below the chart for the chosen cell. No primary button: the cell is the action.

FORM: The presence map, fourth on the ordered structure list (authority file, proof desk, galley margins, presence map, concordance, review ledger, production log); seed key 7b530046.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
