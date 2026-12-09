# Landing page: three directions (design only)

Phase 1, 9 December 2026, branch `design/landing`. Nothing here is product code. Open a file in `options/` in a browser; add `?name=first` or `?name=ifstori` to see the name variants. Rebuild with `node docs/landing/build.mjs` (sources in `src/`).

Cover pictures are the world plates in `.data/plates` (gitignored), referenced by absolute file path; they are not committed. Fonts come from `docs/journeys/reader/src/assets`.

| | Direction | Look |
|---|---|---|
| A | The Numbered Shelf: three real covers, a page then a choice, three real last lines, an empty shelf space for the author's book | DESIGN.md's way in (greyboard, ink, one face) |
| B | Page One: the page is the first page of a real chapter, with a contents list; "Read on" reveals more; the end floods yellow as a cover does when a book opens | The Holmes world's kit (Zilla Slab, Literata, cool paper) |
| C | The Margin: a page of the book beside a page of the story, with the names the world holds marked, and the two it does not | Ink ground, the cover's yellow as a highlighter and a final flood |

Real copy: titles, hooks, first and last paragraphs, choices and endings from `docs/stories-to-vet/novel-first/`; the Holmes world profile from `docs/journeys/reader.md`; Austen's own sentences. Drafted or synthetic parts are labelled on each page ("Mockup notes").

## Critique pass (Impeccable)

Assessment A: a reviewer sub-agent, unanchored by the detector, 23/32, 23/32, 22/32 (A, B, C; heuristics 7 and 10 n/a on a Persuade surface). Assessment B: `impeccable detect`, 17, about 34 and 19 findings. Detector findings were mostly deliberate (the world look's own fonts and colours in B and C, a page-in-its-world's-look proof in A, full-bleed bands flagged as cramped padding); none was a contrast failure.

Applied: focus outlines that show on every ground; reduced-motion for the smooth scroll; B's mobile title page shortened so the headline and both actions sit above the fold; B's "Read on" reveals real next paragraphs before asking for an account, and its sections are no longer called chapters when they explain; "as the story engine wrote it" became "a story written as a test"; A's touch cue ("Swipe for more titles") and rights wording for authors; C leads with the reader's experience, pairs a real Austen sentence with the story's opening so a sourced name can be checked, spells out each mark's meaning to assistive technology, and keeps the story hooks on a phone.

Not applied (needs a product decision): covers and "Start reading" go to sign-in; the review wants a signed-out back cover or a story carried through sign-in. C's note sits far from the passage on a phone.

## The name

- **Edition of One** says the mechanism and reads as a press's series line; three plain words, spelled right from hearing. Only near-neighbours: an art-scholarship project called Edition of One and a printer called Edition One. It does not match ifstori.website, so someone who hears it has to search, and the art project competes there.
- **First Edition** is the bookseller's and collector's phrase: generic, used by many businesses (and a tabletop game, Pelgrane Press's *First Edition*; firstedition.com is registered), hard to own or search, and "first" loses "for one reader" and promises a second. It is a description, not a name.
- **ifstori** reads "if-STOR-ee": "if" is interactive fiction and the what-if of each choice, "stori" is story (the word in Welsh and Tok Pisin). It is the address, which matters while the beta is found by link and word of mouth. Risks: heard aloud it is spelled "ifstory" (ifstory.com and ifstory.app are taken by others; ifstori.com and ifstori.app showed no name servers on 9 December, unverified); no exact match turned up in a quick search, but it sits among AI story apps ("IF Interactive Fiction Stories", "If: AI Native Stories", Iffly), the category the owner wants to stay out of; the respelling reads like a start-up. Trademark not checked.
- **If Stories** is descriptive, sits in that same crowd and is weaker than ifstori. Not recommended.

Recommendation: **ifstori**, with the tagline **"Every book an edition of one."** The covers keep "Edition of One · No. 0412" as the imprint, and the 1/1 mark stays; ifstori is the place, Edition of One is what you are handed. This changes PRODUCT.md, which names Edition of One as the product, so it is the owner's call. The fallback is Edition of One as the name with `ifstori.website` printed under the wordmark.
