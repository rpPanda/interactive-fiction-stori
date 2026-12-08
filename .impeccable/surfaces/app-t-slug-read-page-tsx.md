---
version: 1
slug: "app-t-slug-read-page-tsx"
primary_target: "app/t/[slug]/read/page.tsx"
related_targets: ["app/t/[slug]/opening/page.tsx","app/t/[slug]/read/Reader.tsx","app/t/[slug]/read/Journal.tsx","lib/look.ts","lib/published-looks.ts","lib/reading.ts","app/looks/[world]/page.tsx"]
---

# The reading page

## Scope and mode
The chapter reading page, from the opening handover to the epilogue, plus the journal and cast drawer. Mode: Read. Out: sound, typed actions, real generation, the world viewer.

## Audience and job
A reader partway into their own story, on a phone or a laptop, possibly resuming on the other. They read a chapter, choose with the risk in view, and always know roughly how far in they are. Success: they reach the next chapter without noticing the interface. Proof: one synthetic chapter per world (Holmes's London, Pride and Prejudice), labelled "Sample prose, synthetic".

## Direction
One skeleton, a kit per world. The skeleton fixes layout and behaviour: a column of about 60 characters, beats revealed by paragraph at the reader's pace, choices that state their risk, a closed journal, the states below, keyboard and reduced-motion behaviour. A world kit supplies heading and body faces, palette and ground, rule and ornament, how a choice is marked, and how the place illustration sits. A kit may not change layout, control order, the stated risk, or the readability floor (about 17px body, 4.5:1 contrast, a 55 to 68 character measure). The frame keeps only one quiet way out, set in the world's type; the imprint line appears once, as a colophon at the end of the book. The title's band colour stays as the story's one accent inside the kit. The opening flood settles into the kit's ground with no jump. Sample kits: Holmes's London as a two-colour lithograph, Pride and Prejudice as layered cut paper; both are proofs.

## Interaction
- Chapter heading inline ("Chapter four · The Lamp Outside"), no eyebrow. Progress lives in the heading and in chapter marks in the journal; no persistent bar.
- Reveal: a quiet Continue at the end of each beat (also Space, or a tap). Read text never hides. Reduced motion or "show the whole chapter" reveals all.
- Choices: 3 or 4, each with a risk line. A made choice collapses to one line of story. Consequence shows in prose, never in banners.
- One place plate inline between beats on first arrival in a place; no picture, no slot.
- Journal and cast: closed by default, opened by a text control; a side leaf on a laptop, a sheet on a phone. Where you are, what you know, people met, choices by chapter.
- Waiting: heading and place plate first, text follows; on a long wait one plain sentence. No spinner.

## States and ranges
Arriving from the opening, mid-reveal, choice pending, choice made, waiting, provider down (earlier chapters readable), epilogue won and lost, resuming on another device, reduced motion, journal open. Chapters of 6 to 12 beats of 40 to 90 words; choices up to about 12 words with a risk line up to about 14; chapter titles up to 6 words; journal 0 to about 20 entries.

## Constraints
- Anti-goals: a chat box, a typewriter effect, a spinner, a stat bar or HUD, "your choice mattered" banners, eyebrow labels, cream paper with a serif, near-black with neon.
- Covers and plates are checked against the world's content rating; image prompts never name living illustrators.

## Unresolved
- Accessibility standard (deferred by the owner); the floor above is a working baseline.
- Hosting.
- Final art direction per world is set when each world is built; these kits are proofs.

## Kits chosen
Chosen by the owner on 9 December 2026 from two rendered candidates per world.
- Holmes's London, "Fog proof": lamp-black ink (#18212e) on fog-green stock (#dde1d6), Zilla Slab headings, Literata body. Choices are numbered blocks printed in the band colour; chapter ends on a thick-and-thin rule; plates sit in a ruled frame. Declined: "Gaslight", a dark soot kit.
- Pride and Prejudice, "Silhouette": black ink (#1c1316) on rose paper (#e9d3cc), Gilda Display headings, EB Garamond body. Choices are marked with a small cut oval in the band colour, labels in italic; the chapter closes on an ink oval. Declined: "Cut paper", duck-egg with Bodoni and Caslon.

## Looks are data
Decided by the owner on 9 December 2026. A world's look is a record of tokens (lib/look.ts): paper and inks, a heading and a body face from a curated self-hosted list of 42 families, size, leading and line length, how a choice is marked, how a chapter closes, the plate frame, and the art direction every plate prompt starts with. Code checks the readability floor (contrast of 4.5:1 or more for both inks on the page and the journal, fonts from the list with the weight they need, bounded sizes); a look that fails is never shown to readers. Only a world builder edits a look, in the look editor at /looks/[world], which previews the real reading page; readers cannot restyle a world at all. A model drafts a world's first look from its profile during world derivation (W3), using the same schema; the builder then edits it. Publishing waits for world storage; until then the published looks are in lib/published-looks.ts.

## Direction contract
THESIS: The reading page is a book that each world prints in its own inks, on one fixed skeleton. It refuses the chat thread, the game HUD, and the reading-app default of one neutral theme for every story.

OWN-WORLD: No frame chrome but a way out. The world's ground and ink, its two faces, its rules and its choice mark; the title's band colour appears only as fills with its own ink: the cover's bar above the heading, the choice marks, the current chapter in the journal.

STORY: The reader carries on from the opening flood into the world's page, reads a paragraph at a time, sees what each choice risks, chooses, and reads the consequence as prose. The journal remembers what they learned and whom they met.

FIRST VIEWPORT: A thin running head: "Tonight's titles" at left, the book's title in italic at centre, "Journal" at right. Below, a 38rem column: the band bar, a two-line heading (chapter number in the body face italic, then the chapter title in the heading face), then the first paragraph. Arriving from the title page, the page is still the band colour and settles into the kit's ground over about 1.5s. Signature interaction: reader-paced reveal (Continue, Space, or a tap) with each paragraph rising in. Motion grammar: exponential ease-out, one move at a time; reduced motion shows the chapter whole.

FORM: One skeleton with a kit per world, the structure fixed by the shape round rather than a concept roll (no seed key; concept-seed was not run because the brief fixed the structure). Code-led.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
