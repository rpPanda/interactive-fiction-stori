# Reading page UI upgrade

Status: findings only; no item is marked done, and the reading page has changed since the audit. Check the code before relying on the list. Built from impeccable's audit of /t/[slug]/read on 10 December 2026: a code-level review of app/t/[slug]/read/Reader.tsx, Journal.tsx, read.module.css, OpenBook.tsx, lib/look.ts and lib/font-faces.css against DESIGN.md "The reading page", plus the impeccable detector. Not seen in a browser (the server on :3000 belonged to another project). Score 14/20, Good: accessibility 3, performance 2, responsive 3, theming 3, integrity 3. The detector's 26 font-size findings are false positives: this page's own type scale is documented in DESIGN.md's reading-page section.

## Steps
- [x] UI-1 Accessibility and state fixes (1 P1, 4 P2, P3s)
- [x] UI-2 Performance: polling, sample tick, bundle, fonts
- [x] UI-3 Copy, CSS and theming cleanup
- [x] UI-4 Night reading and text size
- [x] UI-5 Who's who, spoiler-safe (interim done in phase 2: the story's own words from finished chapters; full version after Engine A)
- [x] UI-6 Longer books: part pages, interlude, position (after Engine E)
- [x] UI-7 Frontispiece at the bound edition (after Engine G)
- [ ] UI-8 Polish and browser verification after each landing
- [x] UI-9 Changing narrators and forms within a chapter (after Engine C)

## Rules this plan keeps
DESIGN.md's reading-page rules hold throughout: the skeleton holds (a look changes faces, inks, ground, marks and art direction, never layout or control order), set as you read (no spinner, no progress bar, no "generating"), told not tracked (no consequence shown), every ending is an ending, the readability floor. Every new feature below is written into DESIGN.md's reading-page section before it is built.

## UI-1 Accessibility and state fixes (impeccable harden)
1. [P1] Announce choices. When the choices appear, the live region says "What does <first name> do? <n> choices below." and focus moves to the fieldset legend whenever focus is on body (today focus moves only if Continue itself had focus). Reader.tsx:478-486, 632-634, 958-970.
2. [P2] Journal survives crossing 1100px. Keep the switching flag set until the dialog's close event; in onCloseEvent, re-present when switching, else close. Journal.tsx:59-65, 80-81.
3. [P2] Space keeps continuing while the wide, non-modal journal leaf is open; suppress shortcuts only when the dialog is modal. Reader.tsx:623-626.
4. [P2] The long-wait sentence works for real stories: compute the wait from the edition's arrival time for live titles (turnAt is set only for samples). Reader.tsx:252-276.
5. [P2] Stop double announcements: the live region says a short cue ("Passage added"), not the passage text; delete the hidden duplicate of the wait sentence. Reader.tsx:745, 958-970.
6. [P3] Journal list aria-hidden (empty items announced), aria-describedby on the disabled whole-chapter checkbox, aria-controls and aria-haspopup="dialog" on the Journal button, aria-keyshortcuts on Continue (Space) and Journal (J), aria-disabled instead of disabled on Open the book so focus is kept. Journal.tsx:136-146, 197-204; Reader.tsx:782, 851-858; OpenBook.tsx:48.
7. [P3] Forced colours: chapter marks keep read/unread/current distinct with borders or glyphs, not fill alone. read.module.css:973-981.

## UI-2 Performance (impeccable optimize)
1. [P2] Live polling: skip setLiveRead when the poll returns what is already held, and pause the 2.5 s poll while document.hidden. Reader.tsx:355-363.
2. [P2] Sample turn: update the clock only when the paragraph count would change, and memoise compile on story and progress. Reader.tsx:259, 444-451.
3. [P2] Bundle: move PLACES, fill and numberWord out of lib/reading.ts into a small module; pass sample prose only from the samples route, so about 40 KB of sample text leaves every real reading page. Reader.tsx:29.
4. [P2] Fonts: preload the body face's italic 400 (chapter numbers, told lines, captions use it). lib/look.ts:150-154.
5. [P3] Don't preload Schibsted Grotesk on the reading page; it appears only on onward covers after about 4.5 s. app/layout.tsx:6-10.

## UI-3 Copy, CSS and theming cleanup (impeccable clarify)
1. One sentence where DESIGN.md asks for one. Reader.tsx:70-71, 576-578, 753-755.
2. Remove stale CSS: the margin-consequence rule (forbidden by DESIGN.md) and the rules for a summary element that no longer exists. read.module.css:381-382, 801-813.
3. Arrival colour: clear data-arrive through state so the running title changes colour when arrival ends, not on the next unrelated render. Reader.tsx:842.
4. checkLook also checks band ink on band (the arrival flood sets text on the band). Today's three bands pass by calculation (about 10.5, 6.9 and 8.6 to 1); the check keeps a future band from failing silently. lib/look.ts:68-73.

## UI-4 Night reading and text size (impeccable shape, then build)
- Why: readers read on phones about as often as laptops (PRODUCT.md), often at night; long chapters need comfort controls.
- A look gains an optional night variant: ground, leaf, ink, ink 2, hair, and a plate blend for dark paper. checkLook applies the same floor to it. The two published looks get night variants drawn by hand; drafted looks get one from the look drafter.
- Text size: three steps inside the floor (body 1 to 1.375rem), leading and measure adjusted together.
- Both live in the journal's existing Reading section, are remembered per browser (and per account once signed in), and follow prefers-color-scheme until the reader chooses.
- Done when: both looks pass checkLook in night mode; a phone and a desktop browser check in both modes; no layout change.

## UI-5 Who's who, spoiler-safe (impeccable shape, then build)
- Why: an X-Ray for the story. Tapping a name in the journal's People, or the name in the prose, shows who they are as far as this reader knows.
- Interim version, no new engine work: from the plan's public cast sheet plus the story's recorded facts marked known to the protagonist (src/story/state.ts Fact.knownToProtagonist). Never a fact the protagonist doesn't know; never a secret; never a consequence.
- Full version after Engine A: the world's entity, sheet and facts read through the world tools as of the story's point in the book and filtered by what the viewpoint character knows.
- Done when: a leak test over every stored story shows no answer, clue meaning or unmet character reaches the panel; keyboard and screen-reader check of the panel.

## UI-6 Longer books (after Engine E)
- Part title pages at each act break: the part's name, a headpiece from the director's visual brief (Engine G), and the told line that led there.
- The journal's Where you are shows parts and chapters ("Part two of four, chapter six").
- The act-break interlude page for the rare case the next act is not planned yet: one plain sentence and the ruled blank, no spinner.
- Reading position kept per edition across devices for signed-in readers (check what library sync already does first).

## UI-7 Endings shown in art (after Engine G)
- The bound edition gains a frontispiece: a silhouette of the protagonist reflecting what happened (a mourning band, a ring, a scar), drawn in the look's medium, no identifiable face. Never a stat or a verdict.

## UI-8 Final pass (impeccable polish), then verify
- Browser checks with the web-ui-verification skill: desktop and phone, journal sheet and leaf, crossing 1100px, Space and J, reduced motion, forced colours, 200% text zoom, VoiceOver through one chapter and one choice.
- Re-run impeccable audit; target 17/20 or better.
- npm run typecheck, npm run lint, npm test.

## UI-9 Changing narrators and forms within a chapter (after Engine C)
- Why: a chapter can now hold sections told by different tellers (protagonist, a cast member, a third party such as a witness, a chronicler, a frame narrator) and in different forms (prose, letter, diary, case notes, testimony, document). The reader must always know who is speaking, the way a printed novel shows it, without labels that explain or judge.
- Section marks, per the brief's mark: a scene break in the kit's chapter-close style; a small heading naming the teller in the heading face ("Mrs Hudson", "From Dr Watson's notebook"); or the document's own form.
- Forms set as print: a letter's date, salutation and signature; a diary entry's dated head; testimony as a statement taken down, with its heading and question-and-answer layout; an editor's note in italic ink 2. Body face and measure unchanged (the skeleton holds).
- Passages (the Continue rhythm) break at section boundaries, as they already do at a new place.
- The journal's story so far is unchanged; People can show who told which part.
- Screen readers: each section mark is a heading at the level below the chapter heading, so a reader can move teller to teller.
- Done when: a sample chapter with three sections (a diary, a witness, the frame) reads clearly on phone and desktop; a VoiceOver pass announces each teller; DESIGN.md's reading-page section describes the marks and forms first.

## Kit variables on the page (with Engine G, G9 to G12)
The reading page renders every design variable an author can set in their world's kit: paper texture, justification and paragraph style, first-line treatment, drop caps and initials, epigraphs, headpieces, scene-break and section ornaments, choice marks, document templates, arrival and reveal motion, the page's own words (the journal's name, the Continue label, the end line), and footnotes. Each value is a fixed component variant driven by CSS variables and data attributes, never markup from a model, and each has a reduced-motion and a night form. UI-4 (night reading), UI-9 (narrator marks and forms) and the kit editor's live preview share these components, so the preview is the page.

## Order and size
UI-1, UI-2, UI-3 first (small, independent of the engine, about one landing). UI-4 and UI-5 interim next. UI-6 after Engine E; UI-7 after Engine G; UI-9 with Engine C. UI-8 after each landing.