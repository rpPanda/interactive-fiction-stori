---
version: 1
slug: "app-t-slug-read-page-tsx"
primary_target: "app/t/[slug]/read/page.tsx"
related_targets: ["app/t/[slug]/opening/page.tsx","app/t/[slug]/read/Reader.tsx","app/t/[slug]/read/Journal.tsx","lib/look.ts","lib/published-looks.ts","lib/reading.ts","lib/story.ts","components/Shelf.tsx","app/looks/[world]/page.tsx"]
---

# The reading page and the story experience

## Scope and mode
A reader's whole journey through one story after the way in hands over: the opening handover, reading a chapter, choosing and seeing what a choice changed, waiting while the next chapter is written, the journal and cast, failure, the ending and epilogue, leaving and coming back, and finishing and starting another. Mode: Read. Out: sound, typed actions, accounts, real generation (the sample simulates its timing), the world viewer.

## Audience and job
A reader partway into their own story, on a phone or a laptop, possibly resuming on the other. They read a chapter, choose with the risk in view, and always know roughly how far in they are. Success, S1's test: they finish a short story and want to start another. Proof: The Lamplighter's Ledger as a playable synthetic short story (three chapters, choices that change later chapters, one way to lose, two endings), labelled "Sample prose, synthetic"; A Winter Engagement keeps its one-chapter sample.

## Direction
One skeleton, a kit per world. The skeleton fixes layout and behaviour: a column of about 60 characters, paragraphs revealed at the reader's pace, choices that state their risk, a closed journal, the states below, keyboard and reduced-motion behaviour. A world kit supplies heading and body faces, palette and ground, rule and ornament, how a choice is marked, and how the place illustration sits. A kit may not change layout, control order, the stated risk, or the readability floor (about 17px body, 4.5:1 contrast, a 55 to 68 character measure). The frame keeps only one quiet way out, set in the world's type; the imprint line appears once, in the bound edition at the end of the book. The title's band colour stays as the story's one accent inside the kit. The opening flood settles into the kit's ground with no jump. Sample kits: Holmes's London as a two-colour lithograph, Pride and Prejudice as layered cut paper; both are proofs.

## Interaction
- The edition is one page that grows: chapters already read stay above, readable; the next chapter is set below the one just finished.
- Chapter heading inline ("Chapter two · Hanway Street"), no eyebrow. The last chapter says so ("Chapter three, the last"). No "of N" until the engine marks a chapter final; the journal says the target ("a short story, about three chapters").
- Reveal: a quiet Continue button at the end of each passage (also Space). A passage is a run of whole paragraphs of about 70 words or more, so a quick exchange of dialogue arrives together; a new place and the epilogue open a new passage. Chosen by the owner on 9 December 2026 after the S1 bench's real chapters ran to 28 to 100 paragraphs. Read text never hides. Reduced motion or "show each chapter whole" reveals all that is written.
- Choices: 3 or 4, each with a risk line. A made choice collapses to one line of story, set in the prose in italic with no mark. What it changed shows once, briefly, as a printer's mark and one plain line in the margin (a slip at the foot of the screen on a phone), then fades; the journal keeps it. Consequence otherwise shows in prose, never in banners.
- One place plate inline on first arrival in a place. At a chapter turn the plate is set under the heading before the prose, since the brief knows the place.
- Waiting is the exception: the chapter behind each offered choice is written while the reader reads (owner's choice of writer, Terra at high reasoning: first words after a median 50 s, the whole chapter after a median 88 s), so a reader who reads for about two minutes finds the next chapter ready. A quick reader, or a failed write, meets the wait: the next chapter's heading is set at once, the plate if the place is new, then whole paragraphs only, as each is written. A paragraph not yet written is a ruled blank that slowly darkens. After about 12 seconds one plain sentence. Provider down: everything set stays, Try again. While a chapter is being set its margin carries "Being set"; once set the margin is empty.
- Sample states are listed only on sample and preview routes, never in a reader's own edition; the way-in colophon links to them.
- Ending: after the epilogue the book is passed for press: the bound edition prints line by line (title, how it ended, the choices that made it, number, printed for, set in). Then tonight's titles as covers, and Begin a new edition of this title. No rewind.
- Journal and cast: closed by default, opened by a text control; a side leaf on a laptop, a sheet on a phone. Where you are, how things stand (each line from a choice), what you know (hidden when empty), people met (public part only), choices by chapter.
- A finished book joins the shelf of tonight's titles as a spine.

## States and ranges
Arriving from the opening, mid-reveal, choice pending, choice made, being set, caught up with the setting, a long wait, provider down (earlier chapters readable), the last chapter, ended well, ended badly, passed for press, resuming, resuming on another device, reduced motion, journal open. Chapters of 28 to 100 paragraphs (1 to 164 words, many single lines of speech), which make 10 to 24 passages; choices up to about 12 words with a risk line up to about 14; a "changed" line up to about 14 words; chapter titles up to 6 words; journal 0 to about 20 entries.

## Engine to page
Agreed with the S1 session on 9 December 2026: whole paragraphs, appended as the stream completes each; a chapter title from the brief before the prose; per choice a told line and a "changed" line from the action's effects; standing lines; known facts optional; people with their public part only; an ending with outcome, the chapter it ended in, a line, and epilogue paragraphs. Nothing the protagonist could not know reaches the page. The sample in lib/story.ts compiles to this shape.

## Constraints
- Anti-goals: a chat box, a typewriter effect, a spinner, a stat bar or HUD, "your choice mattered" banners, persistent choice markers in the text, eyebrow labels, cream paper with a serif, near-black with neon, the word "generating".
- Covers and plates are checked against the world's content rating; image prompts never name living illustrators.

## Unresolved
- Accessibility standard (deferred by the owner); the floor above is a working baseline.
- Hosting. Resuming on another device waits for accounts (S4).
- Final art direction per world is set when each world is built; these kits are proofs.

## Kits chosen
Chosen by the owner on 9 December 2026 from two rendered candidates per world.
- Holmes's London, "Fog proof": lamp-black ink (#18212e) on fog-green stock (#dde1d6), Zilla Slab headings, Literata body. Choices are numbered blocks printed in the band colour; chapter ends on a thick-and-thin rule; plates sit in a ruled frame. Declined: "Gaslight", a dark soot kit.
- Pride and Prejudice, "Silhouette": black ink (#1c1316) on rose paper (#e9d3cc), Gilda Display headings, EB Garamond body. Choices are marked with a small cut oval in the band colour, labels in italic; the chapter closes on an ink oval. Declined: "Cut paper", duck-egg with Bodoni and Caslon.

## Looks are data
Decided by the owner on 9 December 2026. A world's look is a record of tokens (lib/look.ts): paper and inks, a heading and a body face from a curated self-hosted list of 42 families, size, leading and line length, how a choice is marked, how a chapter closes, the plate frame, and the art direction every plate prompt starts with. Code checks the readability floor (contrast of 4.5:1 or more for both inks on the page and the journal, fonts from the list with the weight they need, bounded sizes); a look that fails is never shown to readers. Only a world builder edits a look, in the look editor at /looks/[world], which previews the real reading page; readers cannot restyle a world at all. A model drafts a world's first look from its profile during world derivation (W3), using the same schema; the builder then edits it. Publishing waits for world storage; until then the published looks are in lib/published-looks.ts.

## Direction contract
THESIS: Set as you read. The reader's edition is typeset while they read it: each chapter is set below the last, choices are marks on the proof, and the finished story is passed for press as a bound, numbered book. It refuses the chat thread, the game HUD, the choice tracker, and the visible machinery of "generating".

OWN-WORLD: The world kit's ground, inks, two faces, rules and choice mark, unchanged. Print vocabulary added only at the edges: a margin slug while a chapter is being set, a ruled blank for a paragraph not yet set, a proof caret in the band colour beside a fleeting margin note, and the bound edition's printed record at the end. No chrome but the running head.

STORY: The reader reads a paragraph at a time, chooses with the risk in view, glimpses what the choice changed, and reads on as the next chapter is set beneath. At the end they see their book bound: how it ended, the two or three choices that made it, their name and number. Below it, tonight's titles wait.

FIRST VIEWPORT: As built: running head ("Tonight's titles", the title in italic, "Journal"); a 38rem column; the band bar; a two-line heading; the first paragraph; the flood settling over about 1.5s. Signature interaction: the chapter turn. After a choice the told line settles, the margin note flashes and fades, the next heading is set at once, and whole paragraphs land as they are written, the reader catching up into a darkening ruled blank. Second moment: passed for press, the bound edition printing line by line. Motion grammar: exponential ease-out, one live signal at a time; reduced motion shows text whole and swaps fades for cuts.

FORM: "Set as you read", the lead dealt by the surface roll (sixth of my six ordered structures; seed key c6db8f6d), locked by the owner. Code-led.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
