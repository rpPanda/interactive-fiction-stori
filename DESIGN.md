---
name: ifstori
description: A publisher's numbered series on greyboard. Every story is one title in one series (ifstori, the line on every cover), set in a single typeface, with colour carried only by the cover bands.
colors:
  greyboard: "#c6c8c3"
  greyboard-deep: "#b3b5af"
  greyboard-lift: "#d3d5d0"
  ink: "#111111"
  ink-2: "#363833"
  ink-hover: "#2a2a2a"
  ink-muted: "#4b4d48"
  ink-faint: "#6f716c"
  ink-pressed: "#000000"
  greyboard-hover: "#e2e4df"
  picture-ground: "#e2e3df"
  mystery-yellow: "#f2b705"
  romance-crimson: "#b3123a"
  adventure-ultramarine: "#2337c6"
  band-ink-light: "#ffffff"
typography:
  display:
    fontFamily: "Schibsted Grotesk, system-ui, sans-serif"
    fontSize: "clamp(2.5rem, 7vw, 4.75rem)"
    fontWeight: 800
    lineHeight: 0.95
    letterSpacing: "-0.035em"
  headline:
    fontFamily: "Schibsted Grotesk, system-ui, sans-serif"
    fontSize: "clamp(2rem, 4.5vw, 3.25rem)"
    fontWeight: 800
    lineHeight: 1
    letterSpacing: "-0.03em"
  title:
    fontFamily: "Schibsted Grotesk, system-ui, sans-serif"
    fontSize: "1.375rem"
    fontWeight: 800
    lineHeight: 1.2
    letterSpacing: "-0.015em"
  body:
    fontFamily: "Schibsted Grotesk, system-ui, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "normal"
  label:
    fontFamily: "Schibsted Grotesk, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "normal"
  cover-title:
    fontFamily: "Schibsted Grotesk, system-ui, sans-serif"
    fontSize: "8.8cqw"
    fontWeight: 800
    lineHeight: 0.98
    letterSpacing: "-0.025em"
  cover-hook:
    fontFamily: "Schibsted Grotesk, system-ui, sans-serif"
    fontSize: "4.15cqw"
    fontWeight: 450
    lineHeight: 1.3
    letterSpacing: "-0.003em"
  cover-series:
    fontFamily: "Schibsted Grotesk, system-ui, sans-serif"
    fontSize: "3.7cqw"
    fontWeight: 800
    lineHeight: 1
    letterSpacing: "0.02em"
  page-heading:
    fontFamily: "Schibsted Grotesk, system-ui, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 800
  lede:
    fontFamily: "Schibsted Grotesk, system-ui, sans-serif"
    fontSize: "1.1875rem"
    fontWeight: 400
    lineHeight: 1.45
  sub-heading:
    fontFamily: "Schibsted Grotesk, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 700
  secondary:
    fontFamily: "Schibsted Grotesk, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
  small:
    fontFamily: "Schibsted Grotesk, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.45
  caption:
    fontFamily: "Schibsted Grotesk, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
  floor:
    fontFamily: "Schibsted Grotesk, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
rounded:
  none: "0"
spacing:
  pad: "clamp(1rem, 4vw, 3rem)"
  option-gap: "0.5rem"
  group-gap: "2.5rem"
  action-gap: "2rem"
  action-top: "3rem"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.greyboard-lift}"
    typography: "{typography.body}"
    rounded: "{rounded.none}"
    padding: "0.75rem 1.5rem"
    height: "3rem"
  button-primary-hover:
    backgroundColor: "{colors.ink-hover}"
  button-primary-disabled:
    backgroundColor: "{colors.greyboard-deep}"
    textColor: "{colors.ink-2}"
  textlink:
    backgroundColor: "{colors.greyboard}"
    textColor: "{colors.ink}"
    height: "2.75rem"
  option:
    backgroundColor: "{colors.greyboard}"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
    padding: "0.7rem 0.9rem"
    height: "3.25rem"
  option-hover:
    backgroundColor: "{colors.greyboard-lift}"
  option-chosen:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.greyboard-lift}"
  cover-mystery:
    backgroundColor: "{colors.mystery-yellow}"
    textColor: "{colors.ink}"
    typography: "{typography.cover-title}"
    rounded: "{rounded.none}"
  cover-romance:
    backgroundColor: "{colors.romance-crimson}"
    textColor: "{colors.band-ink-light}"
    typography: "{typography.cover-title}"
    rounded: "{rounded.none}"
  cover-adventure:
    backgroundColor: "{colors.adventure-ultramarine}"
    textColor: "{colors.band-ink-light}"
    typography: "{typography.cover-title}"
    rounded: "{rounded.none}"
---

# Design System: ifstori

## Overview

**Creative North Star: "The Numbered Imprint"**

The product is called ifstori (10 December 2026); the name is written the same everywhere, lowercase "ifstori", with the bookends mark (two tall letters facing each other round a bar). The older "Edition of One" imprint and its stacked "1/1" mark are retired from the product (the files stay in `brand/` as history). The way in looks like a small press's series, not a streaming shelf. A cool grey book board is the ground, ink is the only text colour, and every story is one title in the same fixed cover frame, so three different stories read as three books from one publisher. Colour never decorates a page. It appears only as the flat bands of a cover, and again when a cover's own colour floods the page as the book opens.

One typeface, Schibsted Grotesk, does all the work. Hierarchy comes from size, weight and line breaks alone: Extra Bold for anything that names a thing, regular and semibold for everything that explains it. Surfaces are flat and hard-edged. Controls are ink-filled rectangles or ink text with a ruled underline; form fields are printed blanks, a ruled line to write on. The page asks to be handled like a printed object, with one live signal at a time and no spinners.

The frontmatter and the sections through Do's and Don'ts describe the way-in surface (shelf, back cover, cast, note, title page; the commission form is now a sample, and "The world page" below records its replacement). The chapter reading page is recorded in "The reading page" below: one skeleton, dressed per world by a kit.

**Key Characteristics:**
- Greyboard ground, ink text, colour only in genre bands.
- A fixed cover frame at a fixed proportion (1 : 1.55) reused wherever a title appears.
- A cover's picture is the place its story opens in, drawn once per world in the world's look (`src/plates`); type only where none is drawn.
- One typeface, hierarchy by weight and size; tight negative tracking on Extra Bold.
- Square corners everywhere; no gradients; one soft lift under covers.
- Printed controls: ink rectangles, ruled underlines, ruled blanks, ink-filled chosen options.
- Motion is slow, exponential ease-out, one live signal at a time; reduced motion becomes cross-fades.

## Colors

A grey board and black ink, with three loud printed band colours that belong to the books and never to the interface.

### Primary
- **Ink** (#111111): All text, the filled button, rules, the focus ring, the chosen option, the mark on dark. It is the only interface colour.

### Secondary
**Binding.** A world's covers are designed by the build, not by hand. When its three looks have been drafted, a model is asked for a trade binding (`src/looks/binding.ts`): an emblem and a smaller companion stamp drawn as shapes for this world alone, two or three repeats (rows, brick, lattice, roundels, arcade, stripes), two boards, one sentence at the door, and a cloth and foil for each look, chosen beside its paper and pictures. It is shown its own stamps once and mends them. Code (`lib/stamp.ts`, `lib/cloth.ts`) draws the shapes, keeps them in their box, holds the foil off the cloth and the cloth off the paper, and gives each book its own mix from its address: repeat, board, colours and weight. So hundreds of books need no one to choose, and a world's are still a family. A new repeat or board is added there once and every world can use it. **Don't** hand-pick a motif, colour or sentence for a named book in code.

**Boards.** Bands (a picture between bands, the stamps in one border), framed (patterned cloth round an inset picture), side (a tall patterned strip beside the picture), label (the title on a label over patterned cloth). The world's first screen wears one of its own two at the size of the window. A line or question on a board already patterned stands on plain cloth.

**Cloth.** A book's colours come from its world, not its genre: `lib/cloth.ts` binds each title in its world's cloth. The author can change cloth, foil, pattern and the line at the door under "Covers and spines" in the world's look. A world with no stamps of its own (built before them, or whose drawing failed) wears one of eight house motifs (scales, lattice, sprigs, fans, arches, chevrons, stars or ripples) on the bands board, in its look's strongest hue until the author picks. From the title's address each book then gets its own version: one of six pairs (cloth and figure), and the motif's weight, fill and scale. With a foil, the pairs are made of the cloth and the foil; without one they keep to the world's one hue, muted as book cloth is, with gold blocking on the darkest. So a world's books are a family and no two need match. The world itself (its page's first screen, its card's cloth) wears one of the three deep pairs, so it stands off its own paper. A book's title, question, spine and back cover are set in its world's heading face; the series line, number and hook stay in the imprint's. A mark of the book's colour on a reading page (the bar over chapter one, a choice mark) takes whichever of its two colours shows on that paper. Ink is black or white, whichever reads better, at least 4.5 : 1 on both colours. An opened book keeps the cloth it was opened in. On a cover the motif is a strip under the top band, or the whole panel above the question when there is no picture.

The genre is said in words. Genre bands remain for what has no world: samples, a blank cover, a page about a genre. **These are provisional**: the owner may change the genre-to-colour mapping, and the colours may be revised. Treat the band colours and their paired inks as a set that can be swapped as a unit; always apply them through the cover's own band variables, never by hard-coding a colour on a page.
- **Mystery Yellow** (#f2b705), ink text (#111111): Mystery covers and, for a blended title, the thin thread band if the thread is mystery.
- **Romance Crimson** (#b3123a), white text (#ffffff): Romance covers and the romance thread.
- **Adventure Ultramarine** (#2337c6), white text (#ffffff): Adventure covers and the adventure thread.

### Neutral
- **Greyboard** (#c6c8c3): The page ground and the browser theme colour; the cool mid-grey of book board.
- **Greyboard Lift** (#d3d5d0): Text on the ink button, hover wash on an option; the lighter face of the board.
- **Greyboard Deep** (#b3b5af): Hairline dividers, scrollbar track, disabled button fill.
- **Ink 2** (#363833): Secondary text, hints, captions, the scrollbar thumb.
- **Ink Hover** (#2a2a2a): The ink button on hover; **Ink Pressed** (#000000) while it is pressed.
- **Ink Muted** (#4b4d48) and **Ink Faint** (#6f716c): Ink tints for quieter text and the waiting panel of a cover. They are greys of the one ink, not new hues.
- **Greyboard Hover** (#e2e4df): The light hover wash on the ground.
- **Picture Ground** (#e2e3df): The base a cover's picture panel fades in from.

### Named Rules
**The Bands Own The Colour Rule.** Colour belongs to a book. Outside a cover (the first screen of the front page, signed in or out, and of a world's page is one, masthead included: `components/Board.tsx`), a spine, a back cover, or the opened book that a cover floods, the interface is greyboard and ink only. **A world's paper** is the other exception: the free first chapter, a world's card and a world's page are printed on that world's ground, in its inks and faces (`components/Paper.tsx`), so the warmth of the reading page begins before the book does. The account pages (sign-in, sign-up, account, verification, privacy) carry no band or lift either; only the invitation card keeps its band.

**The Pair Rule.** A band colour is always used with its own ink (`--{genre}-ink`). Never put ink text on a band that has a white pair, or the reverse.

**The One Ink Rule.** There is one interface colour. Emphasis is weight, size, an underline, or inverting to ink-filled, never a second hue.

## Typography

**Display Font:** Schibsted Grotesk (loaded via next/font as `--font-frame`, with system-ui, sans-serif)
**Body Font:** the same face
**Label/Mono Font:** none; the label role is the same face in semibold

**Character:** A grotesque with a printed-series feel, set tight and heavy for names and plain for sentences. Because there is only one family, weight contrast and line breaks do what a second face usually does. Lining figures and tabular numerals are used wherever a number is printed.

### Hierarchy
- **Display** (800, clamp(2.5rem, 7vw, 4.75rem), 0.95, tracking -0.035em): The page-level heading of a front-matter step.
- **Headline** (800, clamp(2rem, 4.5vw, 3.25rem), 1, tracking -0.03em): The reader's name on Your books, and the commission sample's summary heading.
- **Title** (800, 1.375rem, 1.2, tracking -0.015em): Option-group legends, section names, spine titles.
- **Body** (400, 1.0625rem, 1.5): Running text and controls; lede paragraphs step up to 1.1875rem at 1.45 in ink-2, held to about 34rem.
- **Label** (600, 0.875rem, 1.3): Captions beneath covers, option details, the "Sample title, synthetic" line.
- **Cover title** (800, 8.8cqw, 0.98, tracking -0.025em), **cover hook** (450, 4.15cqw, 1.3), **cover series line** (800, 3.7cqw, lowercase, tracking 0.02em): Sized in container units of the cover so the frame scales as one object, each with the 0.75rem floor below.

### Type scale
These are the sizes the code uses most (rem, at the 16px root). New text takes one of them. Other one-off sizes already in the code (1.25rem, 1.5rem, 1.625rem, 2rem, 2.25rem) predate this scale and are not migrated; the display and headline clamps above and the reader's own text size stay as they are.
- **0.75rem (12px):** the smallest size. Nothing on a page is set smaller.
- **0.8125rem (13px):** captions and meta text.
- **0.875rem (14px):** labels (see Label above).
- **0.9375rem (15px):** small running text and hints.
- **1rem (16px):** secondary text.
- **1.0625rem (17px):** body (see Body above).
- **1.125rem (18px):** sub-headings.
- **1.1875rem (19px):** ledes.
- **1.375rem (22px):** titles (see Title above).
- **1.75rem (28px):** page headings.

### Named Rules
**The One Face Rule.** One typeface. Hierarchy is size, weight and line breaks only; do not introduce a second family for display or for prose. A world's own faces are the world's, on its paper and its books, and never name anything of the imprint's.

**The Cover Scales Together Rule.** Type inside a cover is sized in cqw of the cover, never in rem, so a cover is identical at any size. The one exception is the floor: cover type never sets below 0.75rem (12px), so the series line, number, title and hook stay legible on the smallest shelf covers.

## Layout

Pages are either a centred single column (max 46rem plus the side pad) for front-matter steps, or a wide measure (max 76rem plus pad). The side pad is one fluid token (clamp(1rem, 4vw, 3rem)) used by the masthead, shelf, columns and colophon alike.

The front page opens on who the reader could be tonight, with others they have not begun in a row under it; its rules are in "The front page" below. The way back into the book being read stands in the masthead, "Continue <title>" and its chapter. Search is not on the first screen: "Find a story" (`/?find=1`) puts the covers there instead, five to a row, captioned by kind and chapters over the world's name, and looks through every title with the shelf filters (see Components); a signed-in reader also has "Save for later" there, an underlined control that reads "Saved" once pressed. Below it, "Or walk into a world": six worlds, changing by night, with a way to all of them; each a card on its own paper, with a picture from one of its stories or, until it has one, a story's first line on its cloth. The sample shelf keeps three covers at near-paperback scale with the book in progress as a spine before them. A hairline-topped colophon closes the page; it carries no demonstration states.

Synthetic titles and demonstration states live only under `/samples`: an index of the sample titles and states, a sample front page at `/samples/front`, and each sample's back cover, one edition page at `/samples/<sample>/edition` (the old cast, note and title-page addresses redirect there) and reading page. The reader's pages (`/`, `/t/[slug]`) never show a synthetic title, a "Sample title, synthetic" caption or the reading page's "Other states of this page" panel; the old `/t/<sample>` addresses redirect to `/samples/<sample>`. Until real titles are on the shelf the front page says "No stories are ready tonight."

Below 700px the shelf becomes one cover at about 80 percent of the width in a horizontal scroll-snap row, with the next cover peeking in; the spine strip turns into a horizontal bar. The back cover spread stacks, with the front cover overlapping the back panel's top edge. Option groups drop from four columns to two below 640px. Vertical rhythm is generous and separated by rules rather than boxes: 2.5rem between option groups, 3rem above action rows, 1rem by 2rem gaps between actions.

Touch targets are at least 2.75rem tall (text links) and 3rem (button).

### Named Rules
**The Rules Not Boxes Rule.** Group content with a ruled line (2px ink for strong, 1px greyboard-deep for hairline) and space. Do not wrap content in bordered or tinted containers.

## Elevation & Depth

Flat. Depth is one device: a soft lift under physical objects (covers, spines, the back cover panel).

### Shadow Vocabulary
- **Book lift** (`box-shadow: var(--shadow-cover)`: a 1px contact shadow and a 24px soft shadow, both in ink): Under a cover, a spine and the back-cover panel only; it lifts a book off the board.

On hover a cover rises 0.375rem (transform, 420ms ease-out); there is no change of shadow. Under reduced motion a cover does not rise. Focus is an outline, never a glow: 3px ink at 3px offset (6px on covers), and on a band the outline takes the band's ink. Form fields show focus as a thicker ruled line (an extra 3px ink underline), not a ring.

### Named Rules
**The One Lift Rule.** The book lift is the only shadow, and it is only on things that are books.

## Shapes

Square. Every corner is 0: covers, bands, buttons, options, fields. There are no pills, no rounded cards and no circular controls. Edges are hard and colour fields are flat. Rules are the form language: 2px ink for strong divisions and the bottom edge of every option and field, 1px greyboard-deep for hairlines. The one recurring silhouette is the cover frame; the other is the bookends mark (two tall letters facing each other round a bar), which in a cover is a flat fill in the band's ink.

## Components

### Cover (signature)
A fixed frame at ratio 1 : 1.55 in four stacked parts. A top band in the book's cloth holds the mark, "ifstori" in lowercase and the edition number, which is left as a blank ruled line ("No. ____") until the reader opens the title. A thin thread band (about 3.4cqw) appears only when the genre is blended. A dominant picture panel fills the middle. A bottom band in the same colour holds the title in Extra Bold and a one-line hook.

Stages: **blank** (bands printed, title and hook hidden), **titled** (title and hook arrive on the band colour, rising 0.35em), **developing** (the picture comes up in place from flat desaturated tone over 2.6s, like a print in the developer), **ready**. While a picture is pending the panel darkens slowly (the one live signal, 5.5s alternate). If a picture fails, a type-only cover shows the cover line large on ink: in its band colour for mystery (yellow), and in the band's light ink (white) for romance and adventure, which read on ink where their own crimson and ultramarine would not. Reduced motion turns every stage into a short fade.

### Buttons
- **Shape:** Square-cornered ink rectangle (0 radius), 3rem tall, padding 0.75rem 1.5rem.
- **Primary:** Ink fill, greyboard-lift text, bold 1.0625rem. The imprint's one primary control.
- **Hover / Focus:** Fill steps to ink-hover over 160ms; focus is the 3px ink outline.
- **Disabled:** Greyboard-deep fill with ink-2 text.
- **Secondary (text link):** Ink semibold text with a 2px underline at 0.3em offset, thickening to 3px on hover; 2.75rem tall.

### Options (printed choice groups)
Radio groups in a four-column grid (two on a phone), each choice a rectangle on the board with a 2px ink bottom rule. Hover washes to greyboard-lift. On the landing, the chosen option settles as an italic told line; the others go quiet. A choice may carry a narrow colour swatch flush to its left edge. The group's title is a Title-weight legend with an ink-2 hint beneath.

### Inputs / Fields
Printed blanks: transparent, no box, a 2px ink bottom rule, semibold text, placeholder in a faded ink-2. Focus thickens the rule with an extra 3px ink underline; an invalid field's rule goes to 3px and its message is bold ink. A large variant sets the field in Extra Bold at up to 2.5rem (the reader's name).

### Navigation (masthead)
A single thin row: the wordmark at the left, then the page's name or "Tonight's titles" with the date in ink-2 beside it, and at the right one ink-underlined text link beside the account: "Sign in", or the reader's name as an underlined control. The name opens a small menu on greyboard lift under a 2px ink rule (Your books, Worlds you build for an author, Authors for the superadmin, Account, Settings, and Sign out after a hairline); a row inks in on hover, Escape closes it, and the space is held while the session is read so nothing shifts. On a title's pages a 0.5rem strip of that title's band colour runs across the top edge. On a phone the middle group wraps to its own line. Each page under the root layout opens with a skip link to its main content (`id="main"`); unknown addresses and failed pages have their own branded pages.

### Shelf filters
A plain form above the covers, on the board and unboxed: a search blank and three ruled selects (Genre, Length, World) in one row, each a 2px ink bottom rule under a small label, the rule thickening to 5px on focus. "Filters" with the number in use opens a panel of tag groups between hairlines, three across, each choice a native checkbox or radio in ink with its count ("Tense (4)"), eight at first and the rest behind "Show all". Content notices sit in their own disclosure and hide titles rather than find them. A choice applies as it is made, and typing after a pause: the covers and their count change in place, dimmed only if that takes long enough to notice, and nothing else on the page moves. There is no Apply. What is in use is listed beneath as underlined words, each with "Remove" and one "Clear all", never as pills, with the number of titles after it. Two columns below 700px, one below 440px. The search also matches a title's author and its source book. The covers wrap into rows (two to a row below 700px). A search shows 30 covers and 12 worlds at first, each with a "Show more" link that adds that many and keeps the filters and counts in the address (`show`, `showWorlds`); a changed filter starts again from the first page.

### Author screens (the builder room)
Story so far (`app/worlds/[worldId]/story/`) is one page of four ruled parts behind a sticky "On this page" list (a wrapping row on phones): What happens, Ways in, Unsettled matters, Always true. What happens is chapter by chapter under a bold heading, in two orders, "As it happens" (default; memories and letters sit where they happen in time, with "Before the book begins" first) and "As the book tells it". An event told after the fact has a 2px dotted rule at its left, key printed above the list. "Not quite" opens an event's correction in place (what it says; for a memory, "When does this happen?"), and a saved move leaves the line with Undo at the top of the page. Ways in and unsettled matters are ruled rows with the chapter at the left, a bold heading or plain stake, who, and up to two quoted passages behind a 2px rule with their place at the right; always-true lines are set bold above their passages.

Overview and Ready for a story (`app/worlds/author.module.css`) are on the proof sheet, built from the same ink and rules as the rest of the room; the mockups in `docs/journeys/author/` are the reference. The world's nav reads Overview, Questions, People, Places, Story so far, Ready for a story, Story requests, History; it wraps on phones so the last item is never hidden. Done is an inked square, to do an open one; the sign-off sheet is ruled rows, and a required line still to do carries a 2px ink rule above it. A look is shown as a real page set in its own paper, inks and typefaces (smaller than readers see it); choices are printed options, the chosen one inked in. Timeline, Material, Quality and Report live behind a Workings page, for the people who run ifstori and not in the author's nav. Bringing a book in, checking it and watching it be read (`/worlds/new`, `/worlds/new/[workId]`, `/worlds/reading/[jobId]`) use the same rules: the file is a wash-filled box that is also the drop target, the chapters are an ink-density strip, the live step is a washed row with a 3px ink edge and its chapters inking in, and a problem is one sentence with at most two answers.

A person's or a place's page (`app/worlds/[worldId]/people/`, `places/`; mockups 06 and 07) leads with its sheet, line by line in reading order: a bold label at the left, the line at reading size, the passages it rests on as small quotes behind a 2px rule, then "Not quite" and Edit as underlined text buttons. Above it one ruled question, "Is this <name>?", with the one ink button "This is <name>"; once said, the heading carries a drawn ink tick in place of the question, and the same tick marks the page in the People and Places lists and in the Overview chart's marks column. How they stand with others, names, where it sits and the rare fixes (join, separate, disguise, leave out) sit in a sticky side column that falls under the sheet below 1000px; the rare fixes are quiet ruled rows, never buttons.

Questions (`app/worlds/[worldId]/questions`) is one queue for what a check doubted and what the author asked for. A question is a ruled row: its place in the book at the left, its title, the paragraph with the quoted words underlined, what we read and what a second reading said, then the answer. A feeling is answered on its own scale as a row of printed tiles from lowest to highest, our reading outlined and marked, one tap per answer; a Yes/No question has two tiles; "The passage doesn’t show it" is a dashed tile. An answer swaps the question for a plain line saying what was done, with Undo, and takes the focus. Groups (the people stories meet most) are a ruled list at the left, a menu on a phone; a pair's strip inks where the two meet in the book and marks the parts holding a question with a boxed foot. Focus is a 3px ink outline on every tile and text button.

On an author's page (a person, a place, History) the line under the masthead is "Something we got wrong? Say it in your own words" with Send, and what comes of it returns under Questions; Propose and Proposals are Workings words. History says where each change came from in words (changed on these pages, an answer under Questions, something you asked for, changed outside these pages), never an internal actor name. Building pages name money as "about $0.87" or "under $0.01", never both.

The title desk (`app/worlds/[worldId]/titles/`), reached from Ready for a story, lists every title on the world's shelf as a reader sees it: a ruled row with the title, its hook, blurb, stakes, first sentence and cast at the left, and its state in words at the right with the one or two actions that state allows. Its back cover and its tags are each changed in place behind a disclosure; the tags are groups of small ink checkboxes, and an author's own can be put back to the ones the plan gave.

### Authors and invitations (`/admin`, `/invite/<token>`)
The superadmin's page (`app/admin/`) is in the builder's room: the proof sheet, a masthead whose mark leads to "Authors", and the author screens' own parts (`author.module.css`), so it reads as the same back office. It is one page of ruled sections: Invite an author (an email field and "Make a link"; the link then stands in a wash panel with a left ink rule, in a monospace line with Copy, and the line says it is shown once), Invitations (a ruled table; the live state is a word inked in, the others are words in ink 2, never colour alone; "Withdraw" is a plain underlined action), Authors (a name and address, whom they build on, and two quiet actions) and Promote a reader. Below 640px each table row becomes a stacked block and the header row is hidden from sight. The invitation page (`app/invite/[token]`) is the reader's card in the adventure band, kind "Author's card": one heading, one line of why, one button.

### Cast list and back cover
The back cover is one flat field in the book's band colour at cover size, holding the question in Extra Bold, the stakes, a blurb, the cast and a ruled facts list. The cast list is rows with a bold name and an ink-2 part: the people the story is with first, then everyone else, "new to this story" for those the book did not have. The reader is not in the cast. When the story's first sentence is known, "It begins" quotes it above the cast, set off by a 2px rule at its left; until then the block is absent. The facts include "Told" (the story's own line, "Through Agnes Pell’s eyes") and no risk, no losing. Under the spread, the title's tags where it has them ("Story tags", a two-column list of bold group names over plain words, then "Content notices"), the defaults as one printed line and the one ink button, "Open the book", with "Make it yours first" and the way back as text links; once the book is begun the button says "Continue" and the terms link goes.

### Your books (`/books`)
The reader's library, on the board's ground and in the way in's own face. It opens with a bookplate between two 2px ink rules: "Printed for" in ink 2, the reader's name as a headline (or "You" when no book carries one), a tally ("Four editions since 2 December. One finished."), and at the far end where the books are kept: "Kept in your account, and in this browser." signed in, else "Kept in this browser, on this device." Below, ruled sections (hairlines, no boxes) in this order: "Reading now", "Being prepared" (a title asked for and not yet planned: a blank cover with its bands printed and "Asked today at 18:34"; if it cannot be planned it says so, with "The worlds" and "Remove"), "Ready for you" (planned, not yet opened: "Read its back cover"), "Saved for later" (titles kept from the shelf, without covers: the name, its world, Open and Remove) and "Finished", each but Saved for later with a count in ink 2. A book is a row: its cover at the left (the drawn picture the edition kept, else type-only) (9.5rem; 6rem on a phone, where the hook is dropped), then the title as a heading, "No. 0421 · world · how it is told", "A short story. Chapter 2 of about 3.", and either "Last read yesterday at 23:10. Your place is kept." or "Chapter three is ready for you.". A finished row quotes the ending's line and says "Three chapters. Finished 6 December." One ink button per page: the most recently read book's "Continue reading"; every other action is an underlined text link ("Continue reading", "Read it again", "Begin a new edition"). On a phone the actions drop under the text. Empty, it says what will stand here and links to tonight's titles. The cover link is a pointer's convenience only (hidden from assistive technology and the tab order); the title row's "Continue reading" is the control.

**The finished shelf.** Finished books stand spine out on 2px ink shelves, 17rem tall, in the order they were finished, as many shelves as they fill. A spine wears the book's cloth, with the motif at both ends, at the head, or all over with the title and number on labels; a title takes two lines at the most. Thickness follows the chapters by doublings (26px + 9.4px for each: 4 chapters 45px, 12 are 60px, 100 are 88px, never over 96px), so a very long book is thicker without dwarfing the rest. Books stand 5px apart and differ a little in height (up to 1.2rem, set by the book's address), so the shelf reads as books and not as a chart. Each is a button: the one taken down stands 0.5rem proud and its row shows beneath the shelves, with the bound book (below) coming round from its spine; the newest is down at first. A book just finished slides into place once, or is carried there from its last page (Carried book). Under reduced motion it fades in and nothing else moves.

**The bound book (`components/BoundBook.tsx`).** A finished book is an object: cover, spine, page edges and back, as thick as its spine on the shelf. It rests with a little of its spine showing, turns under a drag (up and down only with a mouse, so a finger still scrolls the page), the arrow keys and "Turn it over". The back holds how it ended, the number, whom it was printed for and, on a book wider than 10rem, the date. The ending is set as large as its space allows, down to 12px, and one still too long ends in an ellipsis (it is printed in full beside the book). A type-only cover's question is likewise set smaller the longer it is. It stands in two places only: beneath the finished shelf, and after "The end." on the reading page.

The masthead carries "Your books" at the right on the front page, with the count in ink 2 once there is one. On the reading page the running head's way out reads "Your books" once the reader has more than one, "Tonight's titles" before.

### Your edition
One page, `/t/[slug]/edition`, replacing the cast, note and title-page screens: the cover standing beside a title page that is still being filled in, with every field already holding its default, so Open the book works at once. The title in Extra Bold, the terms as one printed line in semibold ("A short story of about 20 minutes, close to Doyle's stories, and tense.") and the world in ink-2 beneath. A published title is told as its author approved it, so its line has no controls. A title the reader asked for has a text link, Change, beside the line; it opens the choices in place as printed option groups under a hairline, and the link goes. Tone stays open, and How close to the books shows only when the start accepts more than one; Person, Tense, Told by and Written in sit behind More choices. Length is never chosen here. A requested title with no closeness the start would accept says "The edition’s terms are incomplete." and Open the book is disabled. A 2px ink rule then sets off How it is told (the story's own line, printed, never editable). A genre for adult characters asks next for the protagonist's age, and refuses in place. Printed for follows, a large printed blank for the reader's name, optional, with the edition number below it as a blank rule ("No. ____ issued when you open it"), then the protagonist's pronouns where the title leaves them open. On Open the number is stamped on the cover and the page (700ms, pressed down from 1.9 times its size), the form locks and is left a beat, then the cover floods as in Opening. A book already begun shows Go on reading and its fields are read only. On a phone the cover stands above the title at 46vw with its hook dropped, since the hook would be too small to read.

### Carried book
From the shelf to chapter one and back to the shelf it is the same book (`lib/carry.ts`, `components/CarriedBook.tsx`). A cover pressed on any shelf lifts 0.625rem at once, crosses to the back-cover page as it arrives (620ms, exponential ease-out, turned 14 degrees on the way) and lands as that page's cover, while the back swings out from behind it (720ms; on a phone it slides out from beneath). The same cover goes on to Your edition, where it takes the reader's name under the title as it is typed. A finished book put on the shelf turns to its spine, and the spine crosses to its place. The journey never holds the page up: a copy crosses over both pages, and if the next page has no such book, or takes longer than 5 seconds, the copy fades. Under reduced motion nothing is carried.

### Opening (signature motion)
On Open, the picture panel grows to fill the screen while the top and bottom bands slide away, then the page floods with the cover's band colour (about 950ms grow, flood from 700ms, exponential ease-out) and the opening continues in that colour with ink-on-band text. The free first chapter opens the same way, and its page comes up through the colour over 900ms. Reduced motion is a 450ms cross-fade to the band colour.

## Do's and Don'ts

### Do:
- **Do** keep greyboard (#c6c8c3) as the ground and ink (#111111) as the only interface colour.
- **Do** reuse the cover frame (ratio 1 : 1.55, four parts) for every appearance of a title, scaled by container.
- **Do** pair each band with its own ink via the cover's band variables, so the genre mapping stays swappable.
- **Do** build controls from ink-filled rectangles, underlined ink text and ruled blanks, all square.
- **Do** carry hierarchy with weight (800 names, 400 to 600 prose), size and line breaks in Schibsted Grotesk.
- **Do** group with rules and space, and show choice by inking it in.
- **Do** keep one live signal on the page at a time, with exponential ease-out, and give every moving thing a cross-fade for reduced motion.
- **Do** label demo content honestly ("Sample title, synthetic").

### Don't:
- **Don't** use a second typeface, pills, rounded corners, bordered or tinted card containers, or gradients.
- **Don't** use colour outside a book: no coloured buttons, links, badges or backgrounds on the board.
- **Don't** add a shadow other than the book lift, or put it under something that is not a book.
- **Don't** show a spinner or a progress bar; titles develop in place.
- **Don't** hard-code a genre colour on a page; read it from the cover's band variables.
- **Don't** treat the genre colours as final; the mapping is provisional and the owner may change it.
- **Don't** apply the way-in's ground, single face or square forms inside a book; the reading page follows "The reading page" below, dressed by its world's kit.

### Not canonized (defects the build carries)
- While a title is planned on the world page, its blank cover darkens and the waiting scene moves beneath it: two live signals at once.
- The title desk's tag groups are boxed in 1px rules, against the Rules Not Boxes Rule.
- The age blank on Your edition shows focus as the 3px outline, not the thicker ruled line other fields use.
- Colour literals now sit in tokens in `app/globals.css` (ink tints, ink hover and pressed, the cover shadow, the picture ground). Some inline swatch colours on options remain; these are build detail, not rules.
- No accessibility standard has been chosen by the owner; contrast and keyboard behaviour of the band pairs (notably white on Romance Crimson and Adventure Ultramarine, ink on Mystery Yellow) have not been audited against one.

## The world page

This section belongs to the world page (`/w/[world]`, `app/w/[world]/`), where a reader arrives in a world, sees the stories ready in it, and can ask for one planned for them alone. The whole page is on the world's paper, in its inks and faces; a world with no look is greyboard. The ask is kept as an edition record (`ask:<key>`, which Your books lists while it is planned), and becomes the title's own edition once it is ready.

### Layout
The first screen is a cover in the world's deep cloth (91svh, at most 64rem): the masthead as its top band, the motif strip, a picture across the full width (the first any of its stories has, or a story's first line on the world's cloth), and a bottom band with the name in its heading face at up to 6rem beside its binding's one sentence (or the first of its setting) and a small line (its book and author, whom it is for, and "shared by its author" when the book is not public domain). Then, on its paper, Ready to read, the ask under a 2px ink rule, and three plain lines: You may meet, You may go to, The time. On a phone the covers become a sideways row and the lines stack.

### Components
- **Ready to read:** covers of 14 to 17rem, each over the first line of its first chapter in italic, then how it is told (`tellingLine`) and its kind and chapters in ink 2.
- **The ask:** a sentence whose choices are words in it, "Tell me *a mystery* *as a short story*.", each an underlined native select, with one ink button. Length and time are one choice because a story set after the book is a short one. A reader with a verified address has a checkbox to be emailed once when it is ready. A genre whose leads must be adults first asks for the protagonist in a printed blank, and says why a lead under 18 is refused. Asking turns the sentence into a blank cover developing in place with the waiting scene beneath it, then "Being prepared for you." ("Your book is being prepared." when the reader chose the cast) and "If you go, it waits in Your books."; past the length's own limit (five, fifteen or twenty minutes) it says "Taking longer than usual." Ready, it is the title's cover; failed, it says so and offers "Try again". Leaving and coming back finds the same ask.

### Named Rules
**The No Spoilers Rule.** The world page names people and places and says nothing about them: what the book's record says of a person can be its ending.

**The Told By Plan Rule.** Anything on the page that says whose story a title is, or how it is told, comes from the plan through the one function (`tellingLine`), and no copy assumes a single protagonist.

**The Develops In Place Rule.** A title being planned is a cover that develops in its slot, with the waiting scene beneath it. No spinner, no progress bar, no countdown; a long wait is one plain sentence.

## The front page

This section belongs to `/`. Signed out (while the site needs an account to read) and signed in, it opens on the same first screen, `components/YouAre.tsx`; what follows it differs (`components/Landing.tsx`; `app/page.tsx`). A search (`/?find=1`) shows the covers and their filters instead. Nothing on it is written or arranged by hand for a book: a title brings its own words, cloth, stamps, face and picture.

### The first screen
**Who you are (signature).** The whole window is the cloth of one book. On the left, one sentence in the world's heading face, as large as its longest word allows: "Tonight, you are / a bookkeeper / in Sherlock Holmes’s London.", who in the cloth's ink and where in its foil. The famous half does the recognising, so a character's own name, which no stranger knows, never leads. Under it the moment, one button, and one explanation: "Read a chapter. Choose what you do. The next chapter is written for you." On the right the story's picture, to the edge of the window (its cloth printed large when it has none). Nothing is boxed. On a phone the picture is a band above the words. A story with no such words yet opens on its character's name, or its title.

**The books.** Along the foot of the screen, five of the night's books in one row (on a phone, a pile), each in its own binding with its stamp, who the reader would be and its world's title. The open one is the same cloth as the screen above it. The row never moves or reorders.

**The turn.** Choosing a book turns the screen into it in place: the old words go (140ms), the cloth and the picture dissolve (440ms), the new words come (280ms). Nothing slides, wipes or changes width, the old screen is never covered by a blank one, and the turn waits up to half a second for its picture. Reduced motion changes at once.

**Colours.** The screen wears the world's own pair (`deep`), so each world is itself at the size of a window; the books wear their own pairs, so the row is varied.

**The words.** `src/story/you.ts` writes them for each title after its first chapter: who, where, now (the moment, stopped before the thing in hand is opened, read or answered) and act (the first thing the character does about it, as an order: "Open the envelope"). The act is the button, so pressing it is the first move in the story and the chapter answers it. They are made only from what a reader may already see and are held to the same spoiler check.

**The picture.** Each title's picture is drawn from its own words: the exact room its first chapter opens in, and in it the one thing the moment turns on (the sealed packet, the key by the schoolbooks), in the world's medium. So the picture, the moment and the button are about the same thing, and two stories in one house never share a picture.

**Who writes it.** Said plainly and quietly, in small print: at the foot of the back cover, at the end of the free chapter and in the home page's colophon. Never in a headline, a badge or beside the button.

### Below it
- **Signed out:** the first choice of the story that opened, each way on a ruled line in the story's face at display size, on greyboard; it is carried into the free first chapter. Then the authors' ink band and the colophon.
- **Signed in:** a link to all of tonight's stories, and the worlds.

**The free first chapter** (`/t/[slug]/first`) is on its world's paper and in its faces, under a masthead in the world's cloth, so the book begun on the front page is the book that opens. It ends with the story's real choices, before any account. The one taken (here or on the front page) settles as its told line, then "Your choice is kept.", the account links and "Choose again". After sign-in the book opens at chapter two with that choice made; if it cannot be made, the book opens at chapter one and offers the choices as usual.

### Named Rules
**The One Sentence Rule.** The first screen says who you are, in which book, what is in front of you and how it works, and nothing else but that chapter one needs no account. A claim, count, price or second explanation goes somewhere else or nowhere.
**The Authors Join By Invitation Rule.** The author section never offers a request form or says that signing up makes someone an author; it says authors join by invitation and points invited people to their link and everyone else to sign in.

## The builder room

This section belongs to the world builder (`/worlds`, and `/works` for builders), an Operate surface where the person building a world checks what was extracted from a book. It is the imprint's back office: the same face, ink, square corners and rules-not-boxes as the way in, on its own ground and at product density. Readers who open a part of a work (`/works/[slug]/[division]`) see the reader's masthead and page instead. Tokens below are recorded here rather than in the frontmatter, which belongs to the way-in record; values are evidenced in `app/worlds/viewer.module.css`.

### Colors
- **Proof** (#ebece8): the builder's ground, the greyboard family lightened so the builder never reads as the reader's shelf.
- **Wash** (#dfe1dc): hover and the chosen row in the chart, empty cells in a world's thumbnail.
- **Rule** (#b3b5af, the way-in's greyboard deep): hairlines between rows.
- **Ink steps**: ink mixed into proof at 48%, 64%, 80% and 100%, for 1, 2–4, 5–14 and 15 or more mentions.
- No hue anywhere. Status is never a colour.

**The Ink Density Rule.** Amount is shown only as ink density in four fixed steps, always with a legend naming the steps. A cell never carries a number in the chart; the number is in its label and title.

### Typography
Schibsted Grotesk, at a fixed rem scale (not fluid), lining figures throughout and tabular figures only in number cells (the face's tabular feature also widens punctuation, so it is never set on running text).
- **Page title** 1.75rem, 800, tracking -0.02em. **World name** in lists 1.25rem, 800. **Section heading** 1.125rem, 800.
- **Body** 0.9375rem at 1.45. **Small** 0.8125rem for meta lines, legends and keys. **Chart numerals** 0.75rem, 600, tabular.
- **Reader text** 1.0625rem at 1.65 within 40rem, wrapped plainly (no `text-wrap: pretty`).

### Layout
A thin masthead closed by a 2px ink rule, then the page at the shared side pad. The presence chart takes the full width: a sticky name column (15rem) and marks gutter, then one equal column per part of the book, never narrower than 24px, scrolling inside its frame. Pages of prose and record (entity, report) hold one right edge at 72rem. Below 700px the chart scrolls sideways only, bleeds to the screen edge so a cut column shows, and folds status marks into the name column.

### Components
- **Masthead:** the bookends mark and "World builder" in 800; the world's name, linking back to its Overview; the world's nav as text tabs (see Author screens), the current one marked by a 3px ink underline and Questions carrying its open count; and the account menu at the right.
- **Kind tabs** (on the Map, reached from Overview and People): Cast, Places, Factions, Items with counts, the current one underlined in ink.
- **Presence chart:** a real table. Names down, parts across, an ink-step bar in each cell where the entity is named; the chosen cell gets a 2px ink outline and its row the wash. Arrow keys move between inked cells; Tab leaves the chart in one step.
- **Status marks:** drawn 14px ink glyphs, never Unicode: two overlapping squares (shares a name), a joined pair (may be a duplicate), a half-inked square (same name as another kind), a dashed square (no mention found). They mark exceptions only.
- **Passage rows:** the quoted paragraph (max 44rem) with the entity's names in bold and underlined, and a right-aligned link naming its place in words ("Section 2, paragraph 3").
- **Ledger rows and disclosures:** ruled rows with hairlines; a disclosure is a ruled row with a drawn ink plus that loses its upright when open, and a count at the right.
- **Reader:** the cited paragraph carries a 3px ink rule in the margin.
- **Buttons:** one ink-filled square button per form for the main action (Save, Add, Propose, Accept, Confirm), 2.75rem tall; everything else is an underlined text button (Edit, Cancel, Remove, Reject, Undo).
- **Fields:** wash-filled with a 2px ink rule beneath and a small ink-2 label above; never boxed.
- **Edit in place:** a ruled row shows its value and an Edit text button at the right; Edit turns the row into its fields with Save and Cancel, and saving leaves one line saying what changed, with Undo.
- **Instruction line:** under the masthead on every world page when editing is on: one wide field, Propose in ink, and a note that nothing changes until accepted.
- **Before and after:** two lines, the old struck through in ink-2, the new plain; mention effects as "239 → 245 mentions" in tabular figures. Accepted, Rejected and Refused are words, never colours.
- **Profile lines:** a bold label, the text at reading measure, and up to three cited passages as small ink-2 quotes behind a 2px rule, each with its place in words at the right.

### Named Rules
**The Book's Own Words Rule.** The builder names a book's parts the way the book does ("chapter" when its headings say CHAPTER, otherwise "part") and never by internal addresses.

**The Exceptions Only Rule.** Marks and emphasis appear only where something needs a decision; a normal entity carries none.

**The Visible Undo Rule.** Every edit leaves a line that names what changed and offers Undo where the edit was made; History keeps every edit after that.

## The reading page

This section belongs to the reading page (`/t/[slug]/read`), where a reader reads their own edition chapter by chapter, like a novel, makes the choice that ends each chapter, and at the end sees the book bound. The page treats the reader as a reader, never a player: no risk, cost, score, verdict or win and loss is shown anywhere in a book. It is one skeleton with a kit per world. The skeleton fixes layout, control order, behaviour and the readability floor; a world's kit, a look and a closed vocabulary of design variables (`lib/kit.ts`, `lib/kit-vocab.ts`: the kit the world's log records (`kit.set`, `kit.lock`, `look.set`) as of the version the story pinned, so a kit set later never changes a book already begun, else the kit published per world in `packs/look/`), dresses it through CSS variables and data attributes (`lib/look.ts`, `lib/kit-style.ts`). Every value of every variable is a fixed variant drawn once in `read.module.css` and `KitParts.tsx`, never markup or style from a model; a look with no kit wears the defaults, which are the page as it was before kits. Inside a book the way-in's greyboard, single face and square forms give way to the kit; the imprint returns only in the bound edition at the end. Tokens below are recorded here rather than in the frontmatter, which belongs to the way-in record; values are evidenced in `app/t/[slug]/read/read.module.css`, `Reader.tsx` and `Journal.tsx`.

### Colors
- **Ground** (`--ground`): the page, and the browser's own overscroll and scrollbar track.
- **Leaf** (`--leaf`): the journal, the phone slip, and the hover wash on a choice.
- **Ink** (`--ink`, also `--rule`): text, strong rules, chapter closes, the focus ring (3px at 3px offset) and the selection.
- **Ink 2** (`--ink-2`): secondary text (running title, captions, hints, the slug, the told lines in the journal and the contents) and the scrollbar thumb.
- **Hair** (`--hair`): hairlines above Continue, between choices and between journal sections.
- **Band** (`--band` with `--band-ink`, taken from the title's cover through the way-in's band variables): the story's one accent. It marks small things only: the 3.5rem by 0.5rem band bar above chapter one, the ledger and cameo choice marks, the current chapter's mark in the journal. It fills the page only during the arrival flood, with band ink text.
- **Night** (`--night-ground`, `-leaf`, `-ink`, `-ink-2`, `-hair`, set on the page whatever the mode; `data-mode` on the page is `auto`, `day` or `night`): the same five inks for a dark page, and a plate blend. A kit's own are drawn by hand (Fog proof: ground #141b26, leaf #1d2633, ink #dde1d6, ink 2 #a9b4b8, hair #34414f); a kit with none gets a page drawn from its day inks (the day ink deepened for the ground, the day ground softened for the ink), held to the same floor. The page takes the night inks in place of the day's, so every rule above holds at night unchanged.
- **Published kits** (the two worlds' own, chosen by the owner): Holmes's London, "Fog proof": ground #dde1d6, leaf #cdd3c6, ink #18212e, ink 2 #3f4a55, hair #b4bcaf. Pride and Prejudice, "Silhouette": ground #e9d3cc, leaf #dfc2b9, ink #1c1316, ink 2 #5b4247, hair #cfaea6.
- **House kits** (`packs/look/`): five starting points for any author in the kit editor, each with its own night inks. Plain proof (Atkinson Hyperlegible throughout, the most legible), Commonplace (Sorts Mill Goudy over Cardo, a private notebook), Woodcut (IM Fell English over Libre Caslon Text, old print), Inscription (Cinzel over Spectral, stone and ceremony) and Field notes (Archivo over Charis SIL, observation and record). The two worlds' own kits are not offered to other worlds.

**The Readability Floor Rule.** Code checks every look before readers see it: ink and ink 2 each at 4.5:1 or more on both ground and leaf; heading and body faces from the curated self-hosted list, the heading in a weight the face has; body size 1 to 1.375rem, leading 1.4 to 1.85, measure 24 to 36em. The night inks pass the same ink floor, and so does every text size below. A look that fails is never published, and a published look that fails throws when loaded.

**The One Accent Rule.** Inside a book the band colour is the only hue beside the kit's inks, and it marks rather than fills. The waiting scene follows the kit too, but for the warm light of its flames.

### Typography
Two faces per kit: a heading face (`--head` at `--head-weight` and `--head-tracking`) and a body face (`--body` at `--body-size` and `--leading`, line length `--measure`). Running text uses old-style proportional figures and hyphenates. Fog proof sets Zilla Slab 700 (tracking -0.015em) over Literata 1.1875rem at 1.62 within 32em; Silhouette sets Gilda Display 400 over EB Garamond 1.25rem at 1.62 within 26em.
- **Chapter heading** clamp(2.25rem, 6vw, 3.5rem) at 1.04, balanced, in the heading face; the chapter number sits above it in body italic 400 ("Chapter two", "Chapter three, the last").
- **Bound title** clamp(2rem, 5vw, 3rem); **Epilogue** clamp(1.75rem, 4vw, 2.25rem); **Journal** 1.75rem; **choice legend** and **onward heading** 1.375rem; **choice label** 1.1875rem; **Continue** 1.125rem. All in the heading face.
- **Body** in the body face at the kit's size; **small** 0.9375rem for the running head, captions, the slug and sample labels.
- Italic is the page's second voice: the running title, the told line, captions, the ending line, and a word the prose itself stresses.
- **Text size:** three steps from the kit's own, chosen in the journal: Smaller (0.125rem less, leading 0.03 more), Standard (the kit's own, the default) and Larger (0.1875rem more, leading 0.03 less), the body size held to 1 to 1.375rem and the leading to 1.4 to 1.85. The column stays 38rem, so the measure takes the number of em that fits it (27em for Fog proof at the largest size); the kit's own measure never grows. Running head, controls and the journal keep their sizes.

**The Kit's Two Faces Rule.** Inside a book, type is the kit's two faces. The imprint's face appears only on the bound book and the onward covers, which are the imprint's own objects.

### Layout
A running head of three parts: the way out ("Tonight's titles", or the samples front in a sample) at the left, the book's title (or its world's name, or the chapter's, as the kit's running head says) in italic ink 2 at the centre, the kit's name for the journal ("Journal") at the right; both controls are underlined body text, 2.75rem tall. Below 640px the title takes its own line. Then one centred column (38rem plus the side pad), starting clamp(2.5rem, 12vh, 7rem) down, with prose held to the kit's measure.

The edition is one page that grows. Chapters already read stay above; each new chapter is set below the last after the kit's chapter close (3.5rem above, 3rem below). Text once shown is never hidden again.

From 1180px the column has a proof margin: the "Being set" slug stands 2.5rem left of the chapter heading (9rem, right-aligned, under a hairline). Below 1180px the slug sits under the heading. From 1100px the journal is a 24rem leaf at the right edge and the column slides left to make room; below that it is a sheet from the bottom (up to 85svh) over a 40% ink backdrop.

### Components
- **Passages and Continue:** a passage is whole paragraphs, closing once it holds about 70 words; a new place, a new section (another teller, a scene break, a letter's date) and the epilogue always start a new one. Continue is a full-width row under a hairline, in the heading face, with "Space" in italic ink 2 beside it (hidden on touch screens). Space presses it; J opens the journal. "Show each chapter whole" in the journal, or reduced motion, shows all that is set.
- **Choices:** after the chapter, a legend ("What does [the reader's first name] do?") and two to four rows between hairlines, each one line in the heading face. A choice is a moment of the story, a mix of two kinds: a deed, what the protagonist does or says, with their name ("Agnes keeps the letter to herself"), and a course, where the story goes ("Follow Tench to the docks"). Nothing beneath it: no risk, cost, warning or hint of what follows. Hover washes to leaf. The mark is the kit's: **ledger**, a 2.75rem block in the band colour with a Roman numeral in band ink; **cameo**, a small band-coloured oval, labels in italic; **rule**, no mark; and, set within the same 2.75rem column, **manicule** (a pointing hand in ink), **seal** (a scalloped disc in the band colour), **numbered** ("1." in the heading face) and **tab** (a small tab in the band colour). The legend is the question, or, as the kit says, the protagonist's first name alone in the same type (the question is still what a screen reader hears).
- **Told line:** a made choice becomes one line of story, in the prose, in italic (roman, if the kit says so), with no mark, box or rule. The words pressed lift off the list and settle into that line, in under three quarters of a second; under reduced motion the line is simply there.
- **Consequences:** what a choice changed or cost is never shown on the page, in a note, a slip or a tally. Later chapters show it in the prose.
- **Chapter close, per kit:** a 2px ink rule (**rule**), a 5px double rule (**double-rule**), a centred ink oval 0.7rem by 1rem (**oval**), or an ornament in ink, 1.25rem tall and centred in the oval's place (**fleuron**, **asterism**, **dots**). The bound page's rules follow the kit's rule or double rule; an ornament close leaves them plain.
- **Being set:** the next heading is set at once, then the plate if the place is new, then whole paragraphs as each is written. A paragraph not yet set is a **ruled blank**: three lines at the body's leading, the last 58% long, darkening slowly from hair to ink 2 (5.5s, alternating), the page's one live signal. While a chapter is being set its proof margin carries "Being set" in italic ink 2; once set the margin is empty. When a chapter is wholly set and read to its end but its choices are not offered yet, the same ruled blank stands where the choices will be, with the same margin slug, and nothing else: no sentence, no control. The choices take its place when they arrive; under reduced motion the blank holds without pulsing, as above. After a live choice the told line settles at once, with one calm sentence beneath it and two quiet underlined links, "Read the story so far" and "Your books": "The next chapter is being set." until the answer comes, then "Your place is kept." while the first words are set. A long wait swaps in its longer sentence; a failed write keeps everything set, says so in one sentence, and offers "Try again". An edition begun under the earlier, game-like rules is read as far as it was written, offers no choices, and says in one sentence that it can't be carried on, with "Begin a new edition of …".
- **The waiting page:** whenever the reader has run out of readable story (a first page, a choice, a part, a passage, an offer), one leaf in the page's own inks says what is happening and offers something optional to do. One wait has one clock: the status sentence alone at first, the picture at 5s, an activity at 20s, a recollection at 45s, and at 75s "Your place is saved. You can return from Your books." (where nothing is saved, "This is taking longer than usual."). The edition's stored choice sets the activity: the passage (the default), a letter to unfold, who you have met, the journey, the chapters looked back over, or quiet; one without its material falls back and never invents it, and only what the reader has already read appears. An activity is always skippable. Its effect, the waiting scene (`WaitingEffect`), is chosen by genre: a **lantern** carried through the dark for mystery, three **candles** to light for romance, a fogged **window** to wipe clear for adventure. Each can be worked from the keyboard, and "Pause motion" stills it. It takes the leaf and ink of the world's look and follows the reader's night; a flame's warm light is the only colour of its own. No spinner, percentage or estimate. When words arrive nothing moves and focus stays where it is: the leaf says "New words are here." with "Continue reading" (or "See choices", "Read the ending"), and a reader who never touched it simply reads on. Failures, holds and closed stories keep their own sentences and actions in its place.
- **Sections and forms:** a chapter may be told by more than one teller and in more than one form (a letter, a diary entry, case notes, a statement, a document). The page sets the teller the way a printed novel does, by the form of the page and a small heading, never by a label that explains or judges. A section's **heading** names its teller in the heading face at 1.1875rem, as an h3, one level below the chapter's h2, so a reader can move from teller to teller; the kit may set a scene mark or a hairline above it. A **scene break** is the kit's scene mark. A section in **prose** is plain paragraphs: the body face and measure never change, and the paragraph after a heading or a break is flush. A section in another form stands in a **document**, in the kit's template for it: a letter (date at the right, salutation, body, signature at the right in italic), a diary entry (dated head in small capitals), case notes (a case file's double rule under its head), a statement (head centred), a document of the story (a cutting: a narrower column, its head a headline). A document announces itself to a screen reader as a group, "A letter", "A diary entry", "Case notes", "A statement" or "A document"; the teller's heading in it is still an h3. A document ends at its signature: what follows it in the same section is the narrator's again, in plain paragraphs. The teller is the name its heading shows, never anything else the story knows of who writes. A chapter with no marks is read, and set, exactly as it always was.
- **Part pages:** a book of more than one part (a medium story, a novel) opens each part, the first included, on a title page set inside the chapter that begins it, above that chapter's heading: the kit's headpiece (the chapter's own is left out, so the two never stack), "Part two" in body italic (1.1875rem), the part's title in the heading face (clamp(2rem, 5vw, 3rem), balanced; the kit's heading case and alignment follow), and beneath them the told line that led into the part, in the page's told style. The chapter before then leaves that line to the part page, so it is set once; the first part has none. Space alone frames it (2.5rem to 4.5rem below, by the window's height): no rule, box or count of parts. The title is an h2 beside the chapters', so a reader can move from part to part. The page shows only a part's title: never what the part is for, and never the name of a part not yet begun. Where the kit's headpiece is a picture and the world's image style draws headpieces, the headpiece is the picture drawn for the place the part opens in (a 9:2 band cut from the middle of a plate-sized picture, laid onto the paper by the kit's blend and dimmed on a dark page as a plate is; decorative, so it has no alt text and never names the place), drawn once for the place and look as the reader comes to the part; until it is drawn, or where the style draws none, the headpiece is the rule. A story of one part has no part pages and reads as it always did.
- **Interlude (between the acts):** when a part has ended, the reader has chosen and the next part is not in the book yet (an act planned late), the last chapter stands read whole with its told line, and below it the part-end page, as quiet as the rest: **the story so far** (an h3, "The story so far", then the told lines of the reader's own earlier turns, the latest four, in italic ink 2 at 0.9375rem: the reader's own words back to them, assembled by code, never a summary and never the part's purpose); **the people met** as names (a name with an entry in the journal is an underlined control that opens it, as in the journal; the rest are plain); **one picture**, the first of those already drawn: the next part's headpiece (the picture of the place it opens in), a cameo of someone central to the act just finished whom the reader has met, or the plate of the place the act ended in, laid on the paper as a plate is (16rem tall at most, dimmed on a dark page), decorative and never captioned, and none where none is drawn: never a placeholder box (on this leaf the reader's own chapter picture takes this slot, uncaptioned, when it was already ready as the stage first showed); and under it **one ruled line** (the ruled blank's rule, one line, darkening slowly from hair to ink 2, still under reduced motion) and the stage in plain words in ink 2: "The next part is being planned." or "The next part is being written.", else "The next part is being set." No spinner, no percent, no count, no timer, no control to wait on, nothing of what the part is for, what comes, or a name not yet met. The part's title page takes its place when it arrives (the told line moves onto it). A chapter that is not the end of a part, with the next not yet in the book (rare), stands read whole with the ruled blank and "The next chapter is being set." as it always did.
- **Place:** the page keeps where the reader is twice: how much of the chapter is revealed (the edition's own), and the paragraph last in view (a record of its own, kept once the reader has moved the page themselves and a moment after the scrolling stops: a scroll the page makes is not theirs). On opening it lands on that paragraph, centred, else on the last passage revealed; until the reader moves the page it goes on following the kept place, because another device's arrives late, from the account. Signed in, the place is a library key per edition, so another device opens the book where this one left it, the newest write standing; it belongs to its story, so a new edition never opens on an old place. A place is never shown: no bookmark, no "pick up where you left off" banner.
- **Place plates:** inline, set before the prose, as often as the kit's picture frequency says: on first arrival in a place (the default), once in each chapter for its first place with a plate, or once in each part of the book (a story of one part has one); never a plate that does not exist. Column width, multiplied onto the ground so the paper shows through, captioned with the place name in italic ink 2. The frame is the kit's: **ruled** (2px ink at 5px inset) or **bare**. Each look carries the art direction every plate prompt starts with: Fog proof is a two-colour lithograph (lamp-black and a fog tint on fog-green paper, crayon grain); Silhouette is layered Regency cut paper (near-black, dusty rose and mid rose on pale rose).
- **Bound edition:** after the epilogue, "The end.", then the bound book in the reader's hands (13rem wide; see Your books), with "Turn it over" and, for its owner, "Put it on your shelf"; then a centred page between 2px ink rules (double in a double-rule kit): the bookends mark at 1.5rem in ink, the title, how it ended in italic 1.1875rem, the number of chapters in ink 2 ("Three chapters."), Contents with each chapter's number in italic and its title, the told line of the turn taken after it beneath in italic ink 2, a noninteractive, uncaptioned thumbnail of the reader's own picture of that chapter where one is ready (Contents may carry these thumbnails), and a colophon in ink 2 ("ifstori" and the number in ink, printed for the reader, set in the kit's faces, the date finished). The story's ending is told in its own words, never as a verdict or score. If the first chapter offered another choice, one italic ink-2 line follows: "A road not taken: “…”." On a sample, tonight's other titles stand as covers (two columns up to 11rem) and "Begin a new edition of …" remains an underlined text control. On a real title, "Begin a new edition of …" is the first action; the owner can then "Review who can read this edition" and "Save your edition card", a private 1200 × 630 PNG showing only the title, imprint line, edition number, finish date and world name. Its link appears only when the title and world can be drawn. The next title in the same world is offered first; if there is none, another title from tonight's shelf is offered, when available. It is named "Next, in <world>" in the kit's heading face, with its cover (11rem, 8.5rem on a phone, the imprint's face), its name, two sentences and "Read next: <title>"; then the sample-sharing link, "Would you read another?" for the owner, and the quiet links, "Browse tonight’s titles", "Your books, where this one now stands finished" and "Your world in <world>, as this story left it".
- **Frontispiece:** where the world's image style draws one, a silhouette of the protagonist stands above the bound title, 14rem at most and 70% of the page's width, laid onto the paper by the kit's blend and dimmed on a dark page as a plate is. It is drawn once, when the story ends, in the kit's medium, and shows what happened only by what the figure wears or carries (a mourning band, a ring, a scar) and how it stands, chosen by code from the ending's tone, what the choices cost and what the story established of the protagonist: never a face, a stat, a number or a verdict. Its alt text says the same in words ("A silhouette of the story’s protagonist, standing still, head a little bowed, with a black mourning band on one sleeve."). It arrives after the page does, quietly (no spinner, no word about drawing), and a bound page without one is as it was.
- **Journal:** closed by default; a leaf beside the column on a wide screen, a sheet on a phone, in the leaf colour, with heading-face section heads between hairlines: Where you are (the chapter, and in a book of more than one part the part before it: "Part two of four, chapter six, Title."; with chapter marks: 0.75rem squares outlined in ink 2, read ones filled ink, the current one filled band), The story so far (each chapter read, by number and title, with the told line of the turn taken after it beneath in italic ink 2: a reader's record, not a list of moves), What you know (hidden when empty), People (bold name, public part, and who's who below), Reading (the whole-chapter setting, night and text size). Close is underlined text; Escape closes and focus returns to the opener.
- **Who's who:** in the journal's People, a person the reader has met who has more to tell is a disclosure: the name is an underlined control (2.75rem tall, `aria-expanded`) that opens, beneath the public part, short lines in ink 2 at 0.9375rem of who they are as far as this reader knows. The story's own words come first, then what the world adds, and each line says where it is from, in italic ("From chapter two.", "From the book.", "From your earlier stories."). **The story's lines** are a sentence or two lifted verbatim from a chapter the reader has finished, on the route they took (trimmed to whole sentences, at most about 240 characters), never a summary written of the story, the latest eight at most, in story order. Only what the protagonist knows and the story has settled: never a belief, a secret, a reveal's meaning, an outcome, a cost, or a person the prose has not yet named (in a line or as its subject); a name two people share names neither; the chapter being read adds nothing until it is finished. **The world's lines** are made by code alone, no model: the world's sheet for them (its summary and status line only, never what it keeps of wants, fears, traits or secrets) and the facts the world records about them, each a plain sentence built from the record ("Agnes Pell lives at Blue Lantern."), six at most. They are read through the world as of the story's place in the book (the part its seat begins at; a story with none reads the whole book) with the reader's own world as it stood when the story began, and cut to what the viewpoint character knows where that is a person of the world. Never a name the book has not used by then (a line that would say it is left out), a secret or a fixed fact, a line or fact from a later part of the book, a claim, a disputed or ended fact or where someone is now, a person the story has not named or a character of the world it has not cast, anything this story's own later chapters or a branch not taken added to the reader's world (it is read only as it stood when the story began), or anything the plan keeps from the reader. A reader who is no one of the world and has no seat is shown the sheet's lines and their own world's facts, never the book's facts. A story that pinned no version of its world has the story's lines alone. A person with nothing told yet is plain text, not a control. No labels (never "clue" or "suspect"), no marker of importance, no stat, no motion. **A name in the prose** opens the same entry: the first mention in each chapter of a person who has something to tell is a control in the text (set as the text is, with a dotted underline in ink 2 that goes solid on hover, and the 3px focus ring), which opens the journal at that person with focus on their entry; Enter and Space press it.
- **Arrival:** the opening's band flood holds, then the ground eases to the kit's over 1500ms after 400ms; the ink switches at the midpoint (1150ms) so text never matches its ground; the running head and Continue fade in at 1300ms; the column rises 1.25rem over 900ms. These are at the measured tempo, as fractions of the arrival's whole (1900ms): the kit's tempo scales them (slow 1.25, brisk 0.7), and no motion runs longer than 2400ms. The kit may instead have an **ink wash** (the opening is the leaf's tone, a shade off the ground, ink unchanged, easing to the ground over the same time; the leaf is a colour the floor already holds the inks to), a **fade from paper** (the ground is the page's own from the first moment; the column and the running head fade in), or **none**.
- **Motion:** exponential ease-out throughout. A new passage or chapter rises 0.5rem over 700ms (or, as the kit's reveal says, fades over 600ms, or comes up out of a 3px blur over 900ms, all scaled by the tempo); the journal leaf or sheet slides in over 420ms; the bound edition prints line by line, each line rising 0.35rem out of a 2px blur over 800ms, 150ms apart.
- **Reduced motion:** chapters show whole; every rise, slide and bleed becomes a 300ms linear fade, whatever the kit's arrival, reveal or tempo; the settle takes 450ms, and the running head and Continue come in over 300ms; the paper's texture and shading no longer fade in; the ruled blank holds at ink 2 without pulsing; the waiting scene is still, its light and its cleared glass changing only when touched, with no Pause control; the bound lines fade 60ms apart; covers do not lift.
- **Forced colours:** paper texture and edge shading are left out, ornaments and initials take the system's text colour, and the waiting scene's rules and controls do the same.

### The Kit's Variants
Each variable of the kit is a fixed variant, drawn once here; its default is the page as described above. The page's root carries each closed list as a data attribute and the ranges as variables (`lib/kit-style.ts`); an ornament is authored geometry in ink, never a model's markup. Every variant has a night form (it is drawn in the page's inks, so it follows them) and, for motion, a reduced form.
- **Paper:** a texture under the text, fixed to the window and drawn in the ink at a whisper (3% to 12%, and 0.55 of that at night): **laid** (fine lines with chain lines every 2.4rem), **wove** (a fine mesh of dots), **vellum** (soft mottling), **fog grain** (crayon grain at three coprime sizes), **foxing** (a few rust spots, whatever the ink). The edge shading (`--vignette`, 0 to 1) darkens the margins by up to 22% in the ink, in black at night. The side margin (`--margin-scale`, 0.75 to 1.5) multiplies the column's side pad and the running head's. Neither paints while the arrival plays.
- **Type:** **justified** text hyphenates, as ragged does (limits of 6, 3 and 3 letters); **indented** paragraphs are indented 1.5em and closed up, the first after a heading, a plate or a break flush; a chapter's first line may be in **small capitals** (0.04em) or **letter-spaced capitals** (0.12em, 0.92em); a heading may be in **small capitals** or **capitals** (0.8em, so they do not outgrow the page) and **centred**; **lining** figures replace the old-style ones.
- **Chapter openings:** the number as **word** ("Chapter two"), **Roman** ("Chapter II"), **Arabic** ("Chapter 2") or **ornamental** (a Roman numeral in the heading face between two 2.5rem rules); a screen reader hears the words whichever is set. The initial of a chapter: a **raised** cap (1.9em, heading face) or a **dropped** cap of two to four lines (`initial-letter`; a float where it is not supported); a picture is a dropped cap until pictures can be drawn. The **epigraph** is set under the heading in italic, 0.9375em, with its source in roman ink 2; it renders only when the kit asks for one and the story supplies it (none do yet). The **headpiece** above the heading is a 4rem rule or the ornament; a picture is a rule until pictures can be drawn.
- **Breaks and closes:** a scene begins where a paragraph is set in another place than the one before it. The break is a **blank line** (the paragraph spacing, or one line when paragraphs are indented), an **asterism**, **three dots** or a **fleuron** in ink 2, centred; a plate that opens the scene is its own mark. A chapter told in sections has its own breaks, stored in it, and the page sets those and infers none; a chapter with none infers one where a paragraph is set in another place. The chapter's close is above.
- **Documents:** a letter, a diary entry, a telegram, a statement, a cutting and a case file are set from three fixed templates, **plain** (set apart by its heading block and signature alone), **set** (between two rules) and **boxed** (a box on the leaf tinted 9% warm, cool or grey). The rule is hair, double or none. A section of a chapter told in a letter, a diary, case notes, a statement or a document stands in one (see Sections and forms); the case notes are a case file and a document of the story a cutting. `DocumentLeaf` sets one from typed parts for anything else.
- **Motion:** arrival, reveal and tempo, as above.
- **Words of the page:** the journal's name, the Continue control, the end line and the running head's content are set from the kit: short, plain, never a word that implies a score, risk or verdict.
- **Marginalia:** footnotes in the frame narrator's voice, in italic ink 2 at 0.9375rem under a hairline at the foot of a chapter, once it is written and read to its end (on or off; only well-formed notes are set, each mark once, and nothing supplies them yet). Who's who in the margin: from 1180px the people met so far stand in the proof margin under the slug, by name and part in ink 2; the journal keeps their fuller entries, and below 1180px the journal alone holds them.
- **Pictures:** the plate frame and blend as above, and how often plates appear (by place, by chapter or by part, within the plates that exist); the cover treatment belongs to the way-in, and the page ignores it.

- **Mood:** the director may, when a story begins, move the variables the kit leaves open to it (a lock set open in the kit editor), within the author's own range or list, to one named variant chosen from the story's tone and genre: hush, lamplit, brisk, ornate, spare, weathered or bright. Each moves only paper (texture, edge shading), motion (tempo, reveal), scene breaks, the chapter close, the headpiece and the initial; each passes the kit's checks with the night inks as well as the day's; the page applies it through the same variables and attributes, so a mood is only ever a kit the author allowed. It never touches the inks, the faces, the reader's night or text size, or reduced motion.

### Night and text size
Night and text size are the reader's, in the journal's Reading section, and they win over every kit variable and every mood a director sets, within the floor. **Night** is one checkbox, "Night: light ink on a dark page". Until the reader chooses, the page follows the device's light (`prefers-color-scheme`) with no flash, and the journal says "Following this device."; once chosen it is remembered, per browser and, signed in, per account (the reader's library keeps it), and "Follow this device" gives the choice back. A choice is also kept in a cookie, one for night and one for text size, which the server reads, so the first paint is already the reader's own, not the device's until the page is hydrated; the browser's copy stays the truth and the cookie follows it. The page's static shell, made before any request, cannot read a cookie, so a one-line constant script after it sets its light from the night cookie before it is painted (nothing else is read or written, and it has nothing built into it, so a content-security policy can allow it by its hash); where none is chosen the shell follows the device. **The first paint is also in the story's own kit:** a cookie (`eoo-story`) names the story the reader has open in each of their latest four titles, so the server paints the kit that story pinned, not the newest kit the author has set since, and nothing swaps when the page asks again from the browser; a title with no story named, and an earlier edition read from `?copy=` (which the cookie does not name), is painted in the kit the cookie or a new story gives and swaps to its own when known, as it did. **Text size** is three radios, Smaller, Standard and Larger, in the same way. A plate on a dark page is laid by the kit's night blend and dimmed (brightness 0.74, contrast 0.95), so its paper does not glow; the journal's backdrop is black at 55%. Nothing moves: the layout, the control order and the column are the same by night and at every size.

### Named Rules
**The Skeleton Holds Rule.** A kit may change faces, inks, ground and its night inks, paper (texture, edge shading, margin), type (justification, paragraph style, first line, heading case and alignment, figures), a chapter's number, initial, epigraph and headpiece, scene-break and chapter-close marks, the choice mark, the legend's wording and the told line's style, the templates of documents, the arrival, reveal and tempo within their bounds, the page's own words, footnotes and who's who in the margin, plate frame and art direction; never layout, control order or the floor, and no kit adds a risk, cost or outcome to a choice.

**The Reader's Comfort Wins Rule.** Night and text size are the reader's, never the kit's or a director's, and the page keeps the floor at every one of them. A reader who asks for reduced motion gets fades, whatever the kit's motion.

**The Set As You Read Rule.** The machinery shows only as print at the edges: the ruled blank, the "Being set" slug, the bound edition. The waiting scene is something to look at, never a report of progress. After a live choice the told line settles at once, with one calm sentence and two quiet underlined links beside it. No spinner, progress bar, countdown or the word "generating".

**The Told Not Tracked Rule.** A choice leaves one italic line of story, and the journal keeps it. What it changed or cost is felt in later chapters, never shown: no note, persistent marker, banner, tally or stat bar in the text.

**The Every Ending Is An Ending Rule.** A book is never lost and never stops short: every way through reads to its last chapter, the truth comes out, and the bound edition follows. Endings differ in tone (hopeful, bittersweet, dark), but nothing on the page names one good or bad, won or lost.

**The Imprint At The End Rule.** The imprint's mark, name and face appear inside a book only in the bound edition and its onward covers.
