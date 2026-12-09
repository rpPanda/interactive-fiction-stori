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

# Round 2 (9 December 2026)

The owner's pick: the name **ifstori**; none of the three options, but "something like C, the margin, designed better": a page that says what ifstori does, with the book beside the story written from it as the way to show it.

- `options/c2-a-open-book.html`: variant A, in DESIGN.md's greyboard look. The book's sentence and the story written from it lie as an open book on the board, with three marked names and three plain notes. Four ruled rows then say what happens: a book is read into a world, a story is written there, you choose after each chapter, every ending is a real ending. Logo direction 3.
- `options/c2-b-the-thread.html`: variant B, bolder. Ink ground, large type, yellow means only "from the book" (and the covers' own band). The same four beats at scale, the endings as large italics, the authors' section on the light board. Logo direction 2.

Critique pass (Opus 5.5 for the design judgement, the detector separately): A 24/32, B 21/32; the Opus review recommended shipping A with B's headline scale and large endings. Fixed: the cover mark drawn far too large (the build left off its class, which also affected the earlier options), name marks reduced from every proper noun to three with notes under the page (it read as entity tagging), a more tense story passage, yellow given one meaning in B, one secondary action instead of two in B's hero, covers keep their hooks on a phone, marked names carry text for assistive technology, "keeps it true to the book" softened to "keeps it to the book's people and places". Not fixed: three identical mystery-yellow covers (all three real stories are mysteries); the left page of A's spread has spare room at 1440.

## Logo

`logo/` holds three directions as outlined SVG (`make-logos.py` draws them from Schibsted Grotesk, `make-sheets.py` writes `logo-1.html` to `logo-3.html`). Each has `logo-*` (mark and wordmark), `mark-*`, `wordmark-*`, white versions and a `favicon-*`.

1. **The fraction**: i over a bar over f, the 1/1 mark's own device carried on. Risk: reads as a division sign and is close to the imprint mark; fails at 16px.
2. **The branch**: an i whose stem sends a branch off at 45 degrees. The most distinctive and the best favicon; but branching paths is the game trope the product avoids, and it is the only diagonal in a square system.
3. **Bookends**: two i's with square dots and a book (a cover at 1 : 1.55, its band cut off by a gap) between them; ifstori begins and ends with an i; the wordmark's i's take the square dots. Quiet, square, about books; at 16px it can read as a bar chart.

**The 1/1 mark and "Edition of One":** keep both as the cover imprint only (the top band, beside the number, so each story is still one numbered edition) and drop them from the masthead, favicon, colophon and app icon. Two marks in the page chrome would compete, and the imprint is what makes a cover a printed object.

**Recommendation: bookends**, in variant A's look. Tagline: "Every book an edition of one."

# Phase 2 (10 December 2026): landed

The owner's pick: variant A, the open book, as is, and logo 3, bookends; name ifstori, tagline "Every book an edition of one."; Edition of One and the 1/1 mark only as the cover imprint. Built as the signed-out home of the app: `components/Landing.tsx` and `Landing.module.css`, copy in `lib/landing.ts`, data in `src/story/front.ts` (the shelf's own titles and plates, three listed worlds with a picture from one of their titles, all through the app's `/plates` route). `proxy.ts` lets only GET and HEAD of "/" through the sign-in gate; `app/page.tsx` shows the landing when the site needs an account and the visitor has no real session, the shelf otherwise. Tests: `tests/landing-gate.test.ts`, `tests/landing-page.test.ts`. Renamed in PRODUCT.md, DESIGN.md (a section for this page, the cream book page), the layout metadata, masthead, colophon and the icons (`brand/` now holds the ifstori logo, mark and favicon; the 1/1 files are `brand/imprint-*`).
