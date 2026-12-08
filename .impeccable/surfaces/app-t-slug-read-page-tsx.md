---
version: 1
slug: "app-t-slug-read-page-tsx"
primary_target: "app/t/[slug]/read/page.tsx"
related_targets: ["app/t/[slug]/opening/page.tsx"]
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
