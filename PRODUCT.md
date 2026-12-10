# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

delegated: Next.js with React, TypeScript throughout. The owner asked for a recommendation and this is it: one codebase serves the pages and the API, and the plan's LLM library (Vercel AI SDK) is commonly used with React. Book extraction runs as a separate long-running worker, not inside a page request.

Also fixed by the plan: any OpenAI-compatible model provider, Postgres with pgvector. Hosting is Cloudflare Workers with Neon Postgres (`docs/DEPLOY.md`).

## Users

**Primary: a fiction reader who wants a fresh story on demand.** They arrive with no attachment to a particular world, wanting something good to read. They read on a phone and on a laptop about equally, so a story has to continue from one to the other.

**Second: the world builder.** The person who feeds books in, reviews what was extracted and publishes a world. At first this is the product owner. Later it is friends with their own manuscripts, then other authors.

Named by the owner but not chosen as the first audience: fans who want to live in a book they already love, and players of text-heavy narrative games.

The first readers are the owner and a few friends, then a private beta within a few months.

## Product Purpose

A book that reacts to you. The reader picks a world and the kind of story they want, reads a chapter, picks one of a few choices, and the next chapter is written for them. Every story ends.

It reads like a novel, not a game. Decided by the owner on 9 December 2026: "it's more of reading like a novel, but you have like some choices that you can make... it should feel more like a journey rather than I'm playing a game and making choices." So there is no losing, no score and no game over. The world is there to keep each story consistent.

It exists because, in the owner's words, products like this usually fail on the experience, and because each interaction should hold meaning instead of the model agreeing to anything.

Success, as the plan defines it: a reader finishes a short story and wants to start another.

## Positioning

The mechanisms below are built as the plan describes them, except where [ARCHITECTURE.md](docs/ARCHITECTURE.md) says otherwise. The plan is `PLAN.md`.

- **Worlds are built from books and checked against them.** Every fact in a world traces to a passage, the world can be viewed at any point in the book, and it changes only through logged operations.
- **The setting and the plot are chosen separately.** A world built from detective stories can carry a romance.
- **Code owns the truth and the plot.** The model writes prose from a plan it cannot change, so the world stays consistent and later chapters remember what the reader chose.
- **Stories are planned to end,** at a length the reader chose, and every ending is a real ending.

## Operating Context

- **Reading:** a chapter, then three or four choices. Some are what the protagonist does or says ("Agnes keeps the letter to herself"), some are where the story goes ("Follow Tench to the docks"). No choice is labelled with a risk or a cost. Lengths are short story (4 chapters), medium (6 to 8) and novel (11 to 14); a story begun before 10 December 2026 keeps its own count. Chapters are generated, so the reader sometimes waits for one.
- **Starting a story:** settings for world, plot genre, tone, length and protagonist, then a premise picked from three.
- **Building a world:** feed in one or more books, work through a review queue, publish a version. The builder browses a world by cast, places and timeline, and opens the source passage behind any fact.
- **Text only.** No voice. Sound, if added, is off until the reader turns it on.
- **Working documents:** `PLAN.md`, `plan/world-creator.md`, `plan/story-creator.md`.

## Capabilities and Constraints

**State:** built and deployed at ifstori.website (book engine phases 1 to 5, commit `c94ad91`, 10 December 2026). What is built is in [ARCHITECTURE.md](docs/ARCHITECTURE.md).

**Constraints the plan fixes:**

- Choices only at first. Typed actions come last.
- Uploaded books are private by default, and the uploader confirms the rights.
- Each world has a content rating.
- A minor, or a character of unknown age, is never cast in a romantic role.
- Copyrighted worlds such as Harry Potter cannot be launched publicly without a licence.

**Terms the product uses,** to keep copy consistent: world, world creator, viewer, operation, fact, claim, tension, entry seat, story settings, playbook, premise, plot, telling, brief, director, spine, gate, thread.

**Undecided:**

- whether a reader can go back to an earlier choice (no story fails, so this would be for curiosity, not a second try)
- the range around each story length
- an accessibility standard
- the visual direction, which is chosen later and not recorded here

## Brand Commitments

- **Name: ifstori.** Chosen by the owner on 10 December 2026, after the domain `ifstori.website`: "if" is interactive fiction and the what-if of every choice, "stori" is story (the word in Welsh and Tok Pisin). Always lowercase, one word. Said "if-STOR-ee"; people who hear it may spell it "ifstory". A quick web search found no product named ifstori; the neighbours are AI story apps ("IF Interactive Fiction Stories", "If: AI Native Stories", Iffly), the category the owner wants to stay out of. Trademark is not checked, and `ifstori.com` and `ifstori.app` were not seen registered on 9 December (unverified).
- **Tagline:** "Every book an edition of one."
- **Edition of One, the imprint.** It was the product's name until 10 December and now stands only on covers: the top band reads "Edition of One" with the stacked "1/1" mark and the story's number ("Edition of One · No. 0412"), so each story is still a numbered title printed once, for one reader. Neither the imprint's name nor its mark appears in the masthead, the favicon, the colophon or the app icon.
- **Imprint mark:** a numeral one over a bar over a numeral one, the printmaker's "1/1" stacked. The bar doubles as a cover band. Chosen by the owner on 8 December 2026. Files: `brand/imprint-mark.svg`, `imprint-mark-white.svg`, `imprint-logo.svg`, `imprint-logo-white.svg`.
- **Mark: bookends.** Chosen by the owner on 10 December 2026 from three directions. Two i's with square dots stand as bookends with a book between them (a cover at 1 : 1.55, its band cut off by a gap): ifstori begins and ends with an i. Square cut, one colour.
- **Wordmark:** "ifstori" in Schibsted Grotesk Extra Bold, tracked tight, with the i's tittles drawn as squares, beside the mark; outlined in the SVG files so the font is not needed to display it (`docs/landing/logo/make-logos.py` draws them).
- **Icon:** the white bookends mark on an ink tile (#111111).
- **Files:** `brand/` holds the mark, the logo (mark and wordmark) in ink and white, `favicon.svg`, `favicon.ico` (16, 32, 48) and `apple-touch-icon.png`; the app serves them as `app/icon.svg`, `app/favicon.ico`, `app/apple-icon.png` and `public/logo.svg`.
- No voice exists yet.
- The owner's one stated commitment: it must not look or feel like a generic AI product.
- The owner named Telltale's games, Suzerain, Roadwarden and Disco Elysium as text-heavy work that succeeds. These were given as examples to learn from, not as a look to copy. Since 9 December the model is a novel, not a game: these stay examples of writing and of choices that are remembered, not of game mechanics.

## Evidence on Hand

- **The plan:** `PLAN.md` and the two files under `plan/`, with the research and sources behind them.
- **Test books:** the Sherlock Holmes books, which are public domain, and Pride and Prejudice as a proposed second. Passages from these are real content that design work can use.
- **Absent, and not to be invented:** readers, testimonials, screenshots, usage numbers, pricing. Generated chapters and built worlds exist (see [ARCHITECTURE.md](docs/ARCHITECTURE.md), "Stories to vet"); any sample chapter or world shown in design work is synthetic and must be labelled as such.

## Product Principles

1. **Reading comes first.** It is a book that reacts, not a chat and not a game interface with text in it. It should feel like a journey through a novel: no score, no stats, no game over.
2. **Choices are felt, not shown.** Every choice matters and later chapters remember it, in the prose. Nothing labels what a choice risks or costs.
3. **A good first page, quickly.** The primary reader arrives with no world in mind, so the way in has to be short.
4. **Stories end, and every ending is a real ending.** A reader always knows roughly how far in they are, and the ending is planned. Endings differ (hopeful, bittersweet, dark), but each one closes the story properly. No story is lost, and none ends early.
5. **The builder can see and correct everything.** Nothing about a world is hidden from the person responsible for it.
