# 05 · The author sets the page

[Board and execution rules](README.md) · Read `DESIGN.md` "The reading page" (its Readability Floor, Skeleton Holds and Reader's Comfort Wins rules), `plan/book-engine/g-art-and-vibe.md` and `plan/book-engine/h-author-controls.md` (H6) first. The owner asked on 17 December 2026: "we should let the author choose maybe fonts and other styling aspects for the story as well right? … we can use generative design as well using LLMs". The rule for every card here: the reader wins. An author sets the character and the defaults of the page, never what a reader needs in order to read it.

## Most of it is built already

Read this before assigning anything. The execution contract's "if already shipped, report evidence instead of duplicating it" applies to the request as a whole. Verified in the code at `3b0a4da`.

| Asked for | Already in the code | Evidence |
|---|---|---|
| The author chooses fonts and styling | A world's **kit**: a heading face and a body face from 42 self-hosted families, five inks by day and five at night, size, leading and measure, and 40 more closed-list or bounded variables in ten groups (paper, type, chapter openings, breaks, choices, documents, motion, pictures, words of the page, marginalia) | `lib/look.ts` `LookSchema`, `lib/kit.ts` `KitSchema`, `lib/kit-vocab.ts`, `lib/font-catalog.json` |
| An author UI with a live preview | The kit editor at `/looks/[world]`, linked from the Ready page and open to the world's own author (the house worlds to the superadmin only). The preview is the real `Reader` in a frame, by day or night, on a laptop or a phone, set on a shared sample chapter (`src/looks/sample-chapter.ts`), not the author's own text | `app/looks/[world]/{page,KitEditor}.tsx`, `app/looks/[world]/actions.ts`, `preview/{page,LivePreview}.tsx`, `src/looks/access.ts` `authorizeKitWorld` |
| Generative design with an LLM | "Draft three kits" from the author's description (text, era, dials) and the world's profile, voice and cited passages. Each candidate must pass `checkKit` or is repaired once or dropped. The author can take a whole kit or one group, or set any variable by hand | `src/looks/draft.ts`, `src/looks/prompt.ts`, `draftKitsAction` |
| Spending recorded in the ledger | Drafting runs under `payer.run`: the author's own key, or the site's key for an author the superadmin has allowed. Every call is recorded in `model_call`. A run is capped at $0.60 (`DRAFT_BUDGET_USD`) with a 120 s deadline. Tests use offline fixtures, and a golden set exists. Recording is not admission: see finding 7 | `app/looks/[world]/actions.ts` `payerOf`, `tests/kit-author-fixture.ts`, `eval/golden/look.draft/` |
| A floor checked on the server | `checkKit` runs on save (`saveKitAction`), in the world reducer (`kit.set`, `kit.lock`, and `look.set` when it carries a kit; a legacy look gets `checkLook`) and again on read (`loggedKit`). It requires 4.5:1 for ink and ink 2 on ground and leaf, by day and at night; body text 1 to 1.375rem; faces from the list; at most three font files; motion of 2400 ms or less; assets of 20 KB or less | `lib/kit.ts` `checkKit`, `src/world/reducer.ts`, `src/looks/current.ts` |
| The reader wins | The reader's night page (the kit's own or a computed one) and three text sizes override the kit, and cookies keep the first paint in the reader's choices. Reduced motion turns every motion in a kit into a fade. The director's mood changes only the variables the author has left open | `lib/reading-kit.ts`, `lib/comfort-cookie.ts`, `read.module.css` (the reduced-motion block), `src/story/mood.ts` |
| An edition keeps its look | A story pins a world version when it begins (`story.world_seq`): the seq its plan was made against, else the latest published version, else, in a world never published, its current seq (`pinFor`). The page wears the kit logged at that pin, first paint included. In a published world a saved kit reaches only editions begun after "Publish a version". In a never-published world, plans made after the save use the saved kit at once, but an edition begun from a plan made earlier keeps that plan's earlier pin and so the earlier kit (`planFitsPublication` holds nothing back without a published version, and the begin path pins `publishedPin ?? row.world_seq`). Pinned editions keep theirs. A story with no pin (begun before pinning) reads the live kit | `src/world/snapshot.ts` `pinFor`, `src/story/store.ts` `createStoryIn`, `src/story/pool.ts` `planFitsPublication` and the begin path, `src/looks/current.ts` `currentKitForWorld`, `app/t/[slug]/read/first-kit.ts`, `readStoryKit`, `tests/reading-first-paint.test.ts` |

**Not built:**

- per-title variants (H6 "Per title"; `src/story/desk.ts` has no kit field);
- a starting point for an author without a key, beyond plain paper (`editorData` starts a world with no kit from `NEUTRAL_LOOK`) or setting about 60 variables by hand;
- merging of identical font files, and a record of each face's size and content hash;
- licence records for the fonts;
- a rule for retiring a font.

A1 has since built the last three: `lib/font-catalog.json` now records `bytes` and `sha256` for each face, and `licence`, `licenceSource`, `licenceFile` and `retired` for each family.

`docs/journeys/build-status.md` still says that a look is read live after a story begins. The pin above shows otherwise; A1 corrects that line.

## What is wrong with what is built

Verified in the code unless marked UNVERIFIED.

1. **Tightening the floor would break old worlds.** `replay` folds `apply` over the log, and `apply` runs `checkKit` on every `kit.set`, `kit.lock` and kit-carrying `look.set` (`checkLook` on a legacy look) (`src/world/reducer.ts`). `loggedKit` runs it again on read. Any new rule would therefore make old operations throw on replay, or switch a pinned edition to another world's published kit or to plain paper. A rule added after a kit was logged must bind only what an author saves from then on.
2. **The file count does not bound the bytes, and some files are duplicates.** `MAX_FONT_FILES` is 3, but one legal kit loaded 247 KB before A1 merged identical files (149,472 bytes now): Merriweather 700 headings over Merriweather 400 and 400 italic. Fog proof loads 77 KB and Silhouette 83 KB. Some families are one variable file saved under each weight's name: `literata/400.woff2` and `700.woff2` have the same MD5, and so do EB Garamond's (the other families were not checked). A kit can therefore fetch the same bytes twice under two URLs.
3. **Retiring a font would change books already begun.** A family removed from the catalogue fails `checkKit`, so every pinned kit that used it falls back as a whole.
4. **Licences are asserted, not recorded.** `scripts/fetch-fonts.mjs` says every face is "under the SIL Open Font License or Apache 2.0". The catalogue holds no licence field, and `public/fonts/` holds no licence text. Whether each WOFF2 keeps its licence in its name table is UNVERIFIED. (Fixed by A1: the catalogue now carries `licence`, `licenceSource` and `licenceFile` for every family, with the licence text beside the files.)
5. **A dark day page takes the reader's choice of light away.** `nightColors` returns a dark day page unchanged, and `checkKit` does not require the day ground to be lighter than the day ink. A kit with a dark day page therefore gives a dark page to a reader who turns Night off.
6. **Forced colours cover only the journal's chapter marks.** The only `forced-colors` block in `read.module.css` restyles `.marks`. Paper textures, the vignette, ornaments and dropped capitals have no forced-colours rule. Whether they still paint or hurt legibility is UNVERIFIED and needs a browser.
7. **Site-paid drafting is recorded but not admitted against the site's limits.**
   - *Accounting:* a site-paid draft call has no key owner, so `siteSpend(db, "month")` counts it with every other stage (`src/llm/spend.ts`), and it uses up `STORY_MONTHLY_USD` for the work admitted after it.
   - *Admission:* a draft run takes no reservation. `payerFor` for the site just runs the work (`src/keys/run.ts`, the `!ownerId || !key` branch), `draftKitsAction` calls `payer.run` directly, and no `reserveSiteSpend` guards it as story work is guarded (`src/story/service.ts`). The day windows do not count it either: the site's (`siteSpend(db, "day")`) counts only `STORY_STAGES`, and the per-reader share (`readerSiteSpend24h`) only those and `plate`. Only the $0.60 run cap and the deadline hold a run.
   - *On the author's own key:* the run is held to the key's optional monthly cap (`payerFor`, `capUsd`), and to nothing else.
   - There is no daily run limit, and the editor shows no cost before a draft starts.
8. **Some models cannot draft at all.** The draft call reserves its worst case before it is sent: the input bound plus `DRAFT_MAX_OUTPUT_TOKENS` (20,000) of output (`reserveFor` in `src/llm/budget.ts`), inside the run's $0.60 `RunBudget`. At $40 per million output tokens (gpt-6.2-astra, claude-fable-5-2 in `src/llm/prices.ts`), the output alone reserves $0.80, so the call is refused and the run stops with nothing kept. On an author's key the draft uses whatever model their key sets for the `strong` role (`modelsFor` → `roleChoice` in `src/llm/providers.ts`).

## Decisions this card makes

- **Authority.** The world's author sets the kit, the house sets the vocabulary, and the reader's comfort wins. No new layer is added. The author does not control:
  - navigation: the way out, the journal and **Aa**;
  - choices: whether they appear, their order and wording, and what their marks mean;
  - consent, sharing and report links;
  - the record in the bound edition;
  - covers, the shelf, the back cover and the social image (the way in belongs to the imprint: DESIGN.md "The Bands Own The Colour Rule");
  - the genre band colours, the focus ring, the layout and the column width.
- **Edition ownership.** Kept as built: the style is fixed through the version pin, not copied into the edition. A kit change never reaches an edition already begun with a pin. In a published world it reaches editions begun after the author publishes a version. In a world never published, new plans use the saved kit immediately, existing plans may keep an earlier kit, and pinned editions keep theirs (owner decision 8 keeps this for now). Editions begun before pinning (null pin) read the live kit, so a kit change does reach them; this card leaves them so, and the editor's copy says so where any exist (A5 step 4). Removing a style means saving a new kit, which works the same way. A font retired for any reason but its licence stays served for as long as any logged kit names it; all the fonts together take 2.6 MB. A font whose licence cannot be verified is retired from new saves and stays served only on the owner's recorded decision; otherwise it is removed, and the editions that used it fall back (owner decision 9). Taking a world down closes its editions (`readStoryKit` returns null for a closed world, as `docs/journeys/publishing.md` describes), and nothing of the kit outlives that.
- **A versioned floor, checked on the server.** The page is held to WCAG 2.2 AA:
  - 1.4.3: 4.5:1 for all text, without using the 3:1 allowance for large text;
  - 1.4.11: 3:1 where a mark carries a state;
  - 1.4.4: text resizable to 200%;
  - 1.4.10: reflow at 320 CSS px;
  - 1.4.12: text spacing.

  WCAG sets no minimum font size. The schema keeps body text at 1 to 1.375rem (16 to 22 px at default settings), and the reader's Smaller step stops at 1rem (`textStep`). The new rules in A1 (light polarity, retired faces, licences) are save rules. They run in `saveKitAction`, on operations being applied now, in pack tests, and wherever a kit is offered to an author (the drafts and the editor's live check), so the author is never offered a kit they cannot save. Replay and read keep the floor that held when an operation was logged.
- **Fonts.**
  - Served only from `/fonts/`, never from a font CDN at read time.
  - Open licences only: OFL-1.1 or Apache-2.0, recorded for each family with its licence text.
  - Already in place: the Latin subset (the `unicode-range` in `lib/font-faces.css`), `font-display: swap`, and preloading of the kit's first-load files.
  - No byte limit on first load (owner decision 3). Identical files are merged, so no kit fetches the same bytes twice under two URLs, and each face's size and content hash are recorded (A1 step 2).
  - No uploads by authors.
  - Schibsted Grotesk comes through `next/font/google`. Next's documentation says it is downloaded at build and self-hosted; this is UNVERIFIED in this worktree, which has no `node_modules`.
- **Values reach the page only as tokens.**
  - `lookStyle` and `kitStyle` set custom properties on the page root through React's `style` prop, and `kitData` sets data attributes. Every value is a `#rrggbb` colour, a family from the catalogue, a bounded number or a word from a closed list, and each variant is drawn once in `read.module.css`.
  - Never raw CSS, HTML, URLs, SVG or font files.
  - The preview accepts a kit only from its parent frame on the same origin, and only if it passes `checkKit` (`LivePreview`).
  - No headers change. There is no Content-Security-Policy today (none in `proxy.ts`, `next.config.ts` or `cloudflare/worker.ts`). If one is added, the kit needs `font-src 'self'` and an allowance for the root's inline `style` attribute: `style-src-attr 'unsafe-inline'` or a stylesheet with a nonce.
- **Moderation.** The only text an author's kit puts on the page is its name and three page words: the journal's name, Continue and the end line. The reducer runs `checkText` on them. `SAFE_WORDS` admits only letters, digits, spaces and plain punctuation, colons included (`lib/kit-vocab.ts`). It rejects slashes and markup; bare domains (`example.com`) and some scheme-prefixed text (`mailto:alice`) pass, as plain text that is never a link; `FORBIDDEN_WORDS` refuses words that imply a score or a risk. Readers report a world from its page, and an admin's take-down closes its editions. No new report path is needed.
- **The LLM only proposes.** As built:
  - it returns three candidates in the closed schema;
  - `checkKit` and one repair hold each to the floor;
  - the author sees them in the preview and takes or discards them;
  - a taken kit is saved as `kit.set`, and reaches readers by the pin rule under Edition ownership.

  No kit-drafting model call sits on the reading path, and no reader ever wears an unsaved draft. If drafting fails or is not available, the author starts from the house kits (A3) or plain paper (`NEUTRAL_KIT`).

## The cost of a proposal

These figures come from the repository, not from a new measurement:

- **Measured on gpt-6-luna.** The golden set run `eval/golden/look.draft/runs/ph5.json` drafted 24 times for $0.097 in total: about **$0.004 for a draft of three kits**.
- **Estimated on other models.** `docs/ARCHITECTURE.md` estimates "about 7k tokens in and 4k out for the three". At the rates in `src/llm/prices.ts` (entered by hand, checked on 8 and 9 December 2026), that is about $0.11 on claude-opus-5-5, before reasoning tokens, which are billed as output. How many reasoning tokens a draft uses is UNVERIFIED.
- **The cap, and what it shuts out.** Every run stops at $0.60, and a call is admitted only if its worst case fits (finding 8). A model at $40 per million output tokens (gpt-6.2-astra, claude-fable-5-2) can never be admitted, whatever a draft would really cost. claude-opus-5-5 ($20) reserves $0.40 of output for the draft call, so its repairs may be refused once the draft has spent; that is UNVERIFIED in a run.
- **Which model runs.** On the site's key, the `strong` tier of `LLM_PRIMARY` (gpt-6-luna by default, per `docs/ARCHITECTURE.md`; the production setting is UNVERIFIED). On an author's key, the model their key sets for the `strong` role (`roleChoice`).
- **On the site's keys, accounting and admission differ.** A site-paid draft is counted in the month's spend towards `STORY_MONTHLY_USD` ($20) once it is recorded. Before A4 it was not reserved against that limit before it started (finding 7). A4 now reserves its $0.60 budget there before the draft starts (`src/looks/draft.ts`), and it is still not counted in the author's `SITE_USER_DAILY_USD` ($2) share. In the G5 pilot, invited authors draft on their own keys only, so site-paid drafting stays with the superadmin (owner decision 7).

## What an LLM adds, and when it is not worth more

House kits give a finished, checked page at no cost. Drafting reads the book (profile, voice and up to four cited passages) and the author's own words, then proposes whole kits with a reason for each group. The reasons also teach the vocabulary.

**The test.** Each `kit.set` records its source in the world's log: `draft: <name>`, `mixed` or `by hand`, plus `house: <name>` once A3 lands. A save that changes only locks is written as `kit.lock` with no new source (`savedAs` in `src/looks/kit-edit.ts`), so count `kit.set` operations only. Count the first ten by authors other than the owner:

- If fewer than three take anything from a draft, build nothing more on drafting (no per-title drafting, no reference images, no more prompt work) and record that on the board. A4's cost line and limit still ship.
- If fewer than three take a house kit, stop adding presets instead.
- If G5 ends with fewer than ten such saves, decide on the saves there are and say how many.

## The design (shape brief)

The owner was not available for the shape interview, so the open decisions went to the owner as questions. The answers of 17 December 2026 are recorded [at the end](#decided-by-the-owner-17-december-2026).

**Job and audience.** There are two surfaces:

- **The author**, at the kit editor (Operate mode). They have built and corrected a world, and want the book to feel like theirs without design training. They spend minutes, mostly on a laptop.
- **The reader**, at `/t/[slug]/read` (Read mode). They must never meet the author's choices as obstacles.

**The author's journey.**

1. On the Ready page, the author follows the link to the kit editor.
2. The first view shows the preview, set on the shared sample chapter (not their own text), and three ways to start:
   - a house kit (A3: no key, no cost);
   - drafts from a description (built; A4 adds the cost line);
   - the page as it is now.
3. The essentials (A5) offer six choices that cover what most authors mean by style. "Every variable" opens today's ten panels.
4. The preview switches between day and night and between laptop and phone. A5 adds Larger text, so the author sees what the reader can override.
5. Save checks the floor and names any failing rule in plain words.
6. In a published world, the author publishes a version on the Ready page before readers see the kit. In a world never published, new plans use the saved kit immediately, while titles already planned may keep an earlier kit. Pinned editions keep theirs; editions begun before pinning (null pin) read the live kit. The editor says which of these applies (A5 step 4).
7. A reader then begins a new edition in the kit. **Aa** still offers night and text size, and reduced motion and forced colours still win.

**The closed set in the essentials.** Every other variable stays under "Every variable".

| Choice | Values | Notes |
|---|---|---|
| Type pairing | A curated list of about twelve heading and body pairs from the catalogue, each passing the save check | "Every variable" still allows any heading face and any body face on the list |
| Size and leading | The kit's own size (1 to 1.375rem) and leading (1.4 to 1.85), offered as three named settings: Compact, Book and Open | The reader's three text sizes move from it |
| Measure | 26 to 34em, offered as narrow, book or wide | The schema allows 24 to 36em; the column is 38rem |
| Palette | Ground, leaf, ink, ink 2 and hair, by day and at night; offered first as tinted grounds with derived inks, then as free colours | The floor and the light polarity are checked live |
| Chapter opening | Number (word, Roman, Arabic or ornamental) and initial (none, raised, or dropped over two to four lines) | Headpiece and epigraph stay under "Every variable" |
| Ornament | Scene break (blank, asterism, dots or fleuron) and chapter close (rule, double rule or oval) | Drawn shapes only |

**Not for the author to set:** everything listed under Authority, and also the reader's text size, night page, whole-chapter reading and reduced motion; anything that moves the layout, the column or the order of controls; sound; the wording of choices; and any upload.

**House kits (A3): five, decided by the owner after a design spike on 17 December 2026** (owner decision 12). They are named by character rather than genre (the band carries the genre). None is on cream paper, which the reading page's design brief lists as an anti-goal ("cream paper with a serif", `.impeccable/surfaces/app-t-slug-read-page-tsx.md`; DESIGN.md and PRODUCT.md do not list it). The spike encoded each kit whole: a night page (optional in the schema; drawn by hand here), every lock fixed (the default when `locks` is empty), and the values this table leaves out, including a plate direction (`plate.direction`, 1 to 900 characters, which every plate prompt for the world carries in its art-direction block; `lib/look.ts`, `lib/plate-prompt.ts`). The files are in [a3-house-kits/](a3-house-kits/README.md), and all five pass `checkKitForSave`. Their night inks, hair, plate directions, size, leading, measure, tracking, marks, paper and motion are a starting point that A3 may change. By `contrast`, ink and ink 2 on ground and leaf run from 6.28:1 (Woodcut's ink 2 on the leaf) to 15.52:1 (Plain proof's ink on the ground) by day; the lowest pair at night is 6.87:1 (Commonplace's ink 2 on the leaf). Font bytes are the sizes of the files `lookFontFiles` lists for first load, after A1 merged identical files.

| Kit | Heading / body (first-load fonts) | Ground · leaf · ink · ink 2 · hair | Body: size · leading · measure | Character |
|---|---|---|---|---|
| Plain proof | Atkinson Hyperlegible 700 / Atkinson Hyperlegible (34,640 bytes) | #eef0ec · #e2e5df · #16181a · #44494d · #c5cac3 | 1.1875rem · 1.7 · 30em | The most legible start, offered as a book page: lining figures, spaced paragraphs, no texture, fade reveal. Every face is sans, so it reads closer to an interface than the others |
| Commonplace | Sorts Mill Goudy 400 / Cardo (57,248 bytes) | #dfe6e2 · #d1dad5 · #1b2422 · #3f4b47 · #b4c1ba | 1.125rem · 1.6 · 28em | A private notebook: indented paragraphs, a small-capitals first line, a raised initial, fleurons |
| Woodcut | IM Fell English 400 / Libre Caslon Text (96,440 bytes) | #dcdad2 · #cfccc2 · #231c16 · #4a4038 · #b5b0a2 | 1.125rem · 1.6 · 28em | Old print: a three-line dropped capital, laid paper, Roman numbers, a double-rule close |
| Inscription | Cinzel 700 / Spectral (54,904 bytes) | #e4e2e8 · #d7d4dc · #1c1a24 · #46424f · #bdb9c5 | 1.125rem · 1.62 · 28em | Stone and ceremony: centred capital headings, ornamental numbers, asterisms. The most different of the five; capital headings may tire the eye over long titles |
| Field notes | Archivo 800 / Charis SIL (64,648 bytes) | #e3e7ec · #d5dbe2 · #172029 · #3e4955 · #b6c0ca | 1.125rem · 1.6 · 30em | Observation and record: lining figures, documents set between rules, dots, tab choice marks |

Broadsheet (Libre Franklin 800 over Libre Caslon Text, 65,896 bytes) was dropped: its justified 17 px body in a 30em measure was the weakest reading of the six, and it was too like Field notes, a cool grey page under a heavy grotesque heading over a text serif.

**Checked after the spike, and still open.** Archivo 800 and Cinzel 700 are drawn from variable files: every upright weight of each family points at one `400.woff2` (`lib/font-catalog.json`, `lib/font-faces.css`; an italic keeps its own file), and each file's `fvar` table has a `wght` axis up to 900 (Archivo 100 to 900, Cinzel 400 to 900, read from the files on 17 December 2026). So the bold should be true, not synthesised, but no render has shown it. Commonplace's 18 px Cardo has not been read on a real phone. Field notes' tab choice marks and set documents have never been rendered: the spike captured only the first screen of the sample chapter. A3 step 1 checks all three before the kits ship.

**Sketches in words.**

1. **The kit editor's first view.**
   - The left two-fifths, under the heading "The page of <world>", holds three starting rows divided by hairlines:
     - "Start from a house kit", with five proof tiles;
     - "Draft from a description", the existing text box and dials with one line of cost in ink 2;
     - "Keep the page as it is".
   - Below them, the six essentials are set as printed option groups, in the builder room's ruled blanks and ink-filled chosen options.
   - A text link, "Every variable", opens today's panels.
   - The right three-fifths holds the preview frame, with segmented controls for Day/Night, Laptop/Phone and Larger text.
   - Save is the only ink button, at the foot of the left column. A failed check prints under it in `checkLook`'s own plain words: "Secondary ink on the journal is 3.9:1; it needs 4.5:1."
2. **A house-kit tile.**
   - A slip at 1 : 1.55 with square corners, on the kit's own ground.
   - "Chapter one" set in the heading face, and two lines in the body face.
   - The kit's name below, in the builder room's label style.
   - The chosen tile takes an ink border. No colour beyond the kit's own inks.
3. **A reader in Woodcut, at Larger, at night.**
   - The running head, the band bar in the title's genre colour, and "Chapter III" in IM Fell English.
   - A three-line dropped capital in night ink on the night ground.
   - Libre Caslon at 1.3125rem (the kit's 1.125rem plus the Larger step), with the kit's 28em measure, which still fits the 38rem column. The laid texture shows at its night strength.
   - **Aa** is open at the Reading section, with Night ticked and Larger chosen. Nothing in the layout has moved.

**States.**

- **Author:**
  - no key: house kits and setting by hand only, and the drafting row says why;
  - drafting under way;
  - drafts dropped by the floor;
  - save refused;
  - a saved change not yet published;
  - published.
- **Reader:**
  - first paint in the pinned kit;
  - an edition with a null pin, begun before pinning, which reads the live kit;
  - a logged kit that fails a later rule: it is still worn under the floor it was logged with, never another world's;
  - a closed world;
  - a retired font, which is still served.

## A1

**Luna · Fonts and the floor: new rules bind saves, never what is already logged.** **Requires:** R2 (merged). May run before B1 with spare capacity, never ahead of a wave 1–2 card (owner decision 11). Own `lib/look.ts`, `lib/kit.ts`, `lib/kit-vocab.ts`, `lib/font-catalog.json` and `lib/font-faces.css` (references and new fields; no font file changes, except removing a family under step 3), `scripts/fetch-fonts.mjs`, licence texts under `public/fonts/<family>/`, the look and kit cases of `src/world/reducer.ts`, `src/looks/current.ts`, the candidate check in `src/looks/draft.ts`, `editorData` in `src/looks/author.ts` (serialise with A3), the live check in `app/looks/[world]/KitEditor.tsx` (serialise with A3, A4 and A5), `app/looks/[world]/actions.ts`, the "read live" line of `docs/journeys/build-status.md`, and their tests. Add no migration. Inspect `src/world/edits.ts` `applyEdits`, `replay` and `lib/reading-kit.ts` `nightColors`.

1. **Split the floor.** `checkKit` stays the floor a logged kit is held to on replay and read, which is today's set of rules. A stricter save check adds the rules below. It runs in `saveKitAction`, in the reducer only for operations being applied now (never during `replay`), and in the pack tests. It also runs wherever a kit is offered to an author, so the author is never offered a kit they cannot save: in `settleCandidates`/`checked` in `src/looks/draft.ts` (a draft that fails only a save rule gets the one repair, or is dropped), in the editor's live check (`checkKit(kit)` in `KitEditor.tsx`), and when the editor's choices are assembled. Drafts stored before the rule are still read under the old floor (`checkedCandidate`/`parseLookDrafts` in `src/looks/store.ts`, through `looksFor` into `editorData` in `src/looks/author.ts`). So `editorData` applies the save check to every choice it offers, and leaves out any that fail it. The stored drafts are not rewritten. Prove it with a test: a stored draft that passes `checkKit` but fails a save rule is not offered. Prove the split with a second test: a log holding a `kit.set` that passes today but fails a new rule still replays, and its pinned edition still wears that kit.
2. **Font bytes.** Record each face's size and a content hash in the catalogue. Where two faces of a family are the same bytes (Literata's and EB Garamond's 400 and 700, for example), point both the catalogue's `file` and the generated `@font-face` rules in `lib/font-faces.css` at one canonical URL, so the browser fetches the file once whichever weight asks for it. Make the same change in `scripts/fetch-fonts.mjs`, so a re-run writes the canonical references. Regenerate the references from the files already on disk, without fetching anything, and leave the duplicate files in place so no URL stops resolving. `lookFontFiles` (`lib/look.ts`) must also drop repeated URLs from the list it returns, so it returns each file once, for preloading. Add no byte limit (owner decision 3); Merriweather stays usable as a body face.
3. **Licences.** Check each of the 42 families against its upstream source. Record `licence` (`OFL-1.1` or `Apache-2.0`) and the source URL, and place the licence text beside the files. A test fails for any served family that has neither a verified licence nor a recorded owner exception. If a family cannot be verified, retire it from new saves (step 4), then stop and report it to the owner with the evidence. Under owner decision 9 it stays served to pinned editions only if the owner records a decision to keep it; otherwise it is removed, its files and `@font-face` rules go, and those editions fall back. That record is the owner's to make, not the implementer's, and nothing is removed before the report. A1 is not done while any family is unresolved.
4. **Retirement.** Add a `retired` flag. The save check refuses a retired face; replay and read still accept it, and its files and `@font-face` rules stay, unless it is removed under step 3. Test that a kit pinned with a retired family still renders in that family.
5. **Light polarity.** The save check requires the day ground to be lighter than the day ink and, where the kit has a night page, the night ground to be darker than its ink. This keeps the reader's Night switch meaningful (finding 5).
6. Correct the line in `docs/journeys/build-status.md` that says the look is read live, citing `tests/reading-first-paint.test.ts`.

**Done:** these tests pass, with new cases for replay, a retired font, merged files, polarity, a new draft that fails only a save rule, and a stored draft that does: `kit`, `looks`, `current-look`, `kit-author`, `kit-author-render`, `reading-kit`, `reading-kit-log`, `reading-first-paint`. Both published kits pass the save check unchanged. In the 02 Laptop pass, load a kit with Literata at 700 and 400 and show one request for the shared file in the network log, with no request to an old duplicate URL. **Rollback:** revert. The new catalogue fields are additive, and nothing logged is rewritten.

## A2

**Haiku · The reader wins at the edges of the vocabulary.** **Requires:** A1. May run before B1 with spare capacity, never ahead of a wave 1–2 card (owner decision 11). Serialise `read.module.css` with any open reader card. Own `app/t/[slug]/read/read.module.css`, `app/t/[slug]/read/KitParts.tsx` (only if a fix needs it), a stress-kit fixture under `tests/` and its render test. Inspect `lib/kit-style.ts`, `lib/reading-kit.ts` and `Journal.tsx`.

1. **Write three test kits.** Each passes the A1 save check.
   - **Dense:** body 1.375rem, leading 1.4, measure 36em, justified and indented, a four-line dropped capital, capital headings, ornamental numbers, foxing, vignette 1, slow tempo and the bleed reveal.
   - **Edge:** every ink pair between 4.5 and 4.7:1, by day and at night, on wove paper.
   - **Plain:** every default, as the control.
2. **Run the browser checks.** Run the Phone, Laptop and Reading passes of the 02 [browser matrix](02-reader.md#browser-matrix) on each kit, and add:
   - the Larger and Smaller sizes with Night on and off;
   - 200% zoom and a 320 CSS px reflow (WCAG 1.4.4 and 1.4.10), with no horizontal scroll and no clipped capital;
   - the WCAG 1.4.12 text-spacing override (line height 1.5, paragraph spacing 2em, letter spacing 0.12em, word spacing 0.16em), with no clipped or overlapping text;
   - Chromium's forced-colours emulation, by day and at night;
   - reduced motion.
3. **Fix only what fails, and only in CSS.** Under `forced-colors: active`, hide the paper's texture and vignette layers, and draw ornaments and initials in `CanvasText` or remove them. Never change kit data or the floor. Also check that the journal's current-chapter mark (a band fill inside an ink border) keeps 3:1 against the leaf as a state indicator: mystery yellow on Fog proof's leaf is 1.19:1, though the ink border may already carry it. If it fails, fix it with the border, not with a palette change.
4. **Record the evidence.** Keep screenshots outside git and give the counts in the handoff.

**Done:** the stress-kit render test, `reading-kit`, `reading-kit-sections` and `reading-first-paint` pass, and the checks above are reported for each kit. Forced colours and text spacing are reported as emulated, not as device evidence. **Rollback:** revert the CSS; no data changes.

## A3

**PM selects, Haiku implements · House kits: a finished page with no key.** **Requires:** A1 and B1 go, because creator work waits on reader evidence. The design spike ran on 17 December 2026, and the owner chose five kits (owner decision 12); the code still waits for the B1 go. Own five new look packs under `packs/look/`, the starting row in `app/looks/[world]/KitEditor.tsx`, `src/looks/author.ts` `editorData` (house kits listed beside the drafts as `from: "house"`), the save source `house: <name>`, and the tests. Inspect `lib/published-looks.ts`, `src/packs/look.ts`, `npm run packs` and the spike's kits in [a3-house-kits/](a3-house-kits/README.md).

1. **Encode the kits.** Start each of the five packs from its file in `plan/roadmap/a3-house-kits/`. The PM may still change the spike's starting values (night inks, hair, plate direction, size, leading, measure, tracking, marks, paper, motion); every lock stays fixed, and each kit must pass the A1 save check. Before they ship, check the three open points under the [house kits table](#the-design-shape-brief) in the browser: Archivo 800 and Cinzel 700 render as true bold, not synthesised from 400; Commonplace's 18 px Cardo reads well on a real phone; and Field notes' tab choice marks and set documents render as intended, on a chapter that has choices and a document. Change the kit, not the reading page, if one fails.
2. **Offer them to every author.** Show "Start from a house kit" to everyone who may edit the world, with or without a key. Taking one replaces the kit in the editor, as "Use it whole" does for a draft, and nothing is saved until Save. The house worlds' own kits are not offered to other worlds.
3. **Record the source.** Save `house: <name>` as the source, so the test above can count it.

**Done:** `looks`, `kit`, `kit-author` and `kit-author-render` pass, with each house kit taken through save, replay and preview. With no key, the editor shows the house kits and the drafting row's reason; with a key, it shows both. Run the Laptop and Phone passes on the editor, and the 02 Reading pass on one house kit. The three checks in step 1 are reported with evidence. **Rollback:** revert. A kit an author has already saved is a full copy in the world's log, so the revert leaves it in place.

## A4

**Luna · Drafting is admitted against the limits it is counted in, shows its cost, and has a daily limit.** Luna, because this is cross-module cost logic (EXECUTION.md). **Requires:** nothing in the code. G5 step 3 requires A4 (see the board and [G5](03-growth.md#g5)). Serialise `KitEditor.tsx` with A1, A3 and A5. Own `draftKitsAction` and `payerOf` in `app/looks/[world]/actions.ts`, the drafting row in `KitEditor.tsx`, the run admission in `src/looks/draft.ts`, the day window's stage list in `siteSpend` in `src/llm/spend.ts`, and tests. Leave `readerSiteSpend24h` as it is (owner decision 7). Inspect `src/story/service.ts` (how story work reserves), `reserveSiteSpend`, `withAdvisoryLock`, `payerFor`, `reserveFor` and `modelsFor`/`roleChoice`. No new table.

1. **Refuse models that cannot draft.** Before a draft starts, compute the draft call's reservation (`reserveFor` at the run's input bound and `DRAFT_MAX_OUTPUT_TOKENS`) for the model that will run: the site's `strong` tier, or the `strong` role the author's key sets. If it is above `DRAFT_BUDGET_USD`, do not offer drafting, and say why in one plain sentence ("This model cannot draft within the $0.60 limit. Choose another model for planning in Settings."). Today that rules out gpt-6.2-astra and claude-fable-5-2. Do not raise the cap to let them in.
2. **Show the cost first.** For a model that can draft, show one line in ink 2 with the model and its expected cost: the measured figure where one exists (gpt-6-luna, "about half a cent"), else the estimate at `prices.ts` rates and the ARCHITECTURE token estimate, then "never more than $0.60". On the author's own key, add their key's monthly cap and what is left of it where they set one (`payerFor` `capUsd`). Invent no figure for a model without a price; such a model is not offered anyway (`isOfferedModel`).
3. **Admit site-paid runs against the site's limits.** Before a site-paid run, reserve `DRAFT_BUDGET_USD` with `reserveSiteSpend` against the same daily and monthly limits that story work uses (`STORY_MONTHLY_USD`, and the daily limit where set), passing the author as the reader. Release it when the run ends, after its calls are recorded. A refused reservation is a plain sentence, never a busy retry. The reservation alone is not enough: once released, a run's settled spend drops out of the daily check, because `siteSpend(db, "day")` counts only `STORY_STAGES`, and `reserveSiteSpend` reads the day from it. So add `look.draft` to the stages the site's day window counts, wherever that daily limit applies. Test it with runs one after another: after the first run's reservation is released, the second is refused when the first's settled spend plus the new reservation passes the daily limit. Under owner decision 7 only the superadmin drafts on the site's keys, so `readerSiteSpend24h` and the author's `SITE_USER_DAILY_USD` share stay as they are. Runs on the author's own key take no site reservation, as now.
4. **Make the daily run limit atomic.** Past the limit, refuse with a plain sentence and the time it resets (owner decision 6: 8 runs per author and 4 per world per UTC day; the superadmin is exempt from the count, not from step 3's reservation). Count today's `look.draft` rows in `builder_run` by `world_id`, and by the world's `owner_id` through `world`. Take the count and claim the run in one transaction under one advisory lock (`withAdvisoryLock`), with the run's `builder_run` row inserted inside it, so two clicks at once cannot both pass. If the columns cannot support the count, stop and report.
5. **Test offline.** Use the existing fixtures (`tests/kit-author-fixture.ts` and the mocked `src/llm/call`), with no paid call. Cover: a model refused for its reservation, a site-paid run refused at the monthly limit, a second run refused at the daily limit by the first run's settled spend after its reservation was released, a reservation released after a run that throws, two concurrent drafts at the limit (only one admitted), the limit after the reset, and the superadmin admitted past the run count but still refused at the site's limits (owner decision 6).

**Done:** `kit-author`, `run-budget`, `prices` and `story-budget-pause` pass, with the cases above. **Rollback:** revert. Reservations expire on their own after `RESERVATION_MINUTES`, and no data changes.

## A5

**Luna · The essentials, if the full editor is the obstacle.** **Requires:** A3, plus evidence from G5 step 3: the invited author could not choose and publish a page unaided within ten minutes, or named the editor as friction. If G5 shows no such friction, close A5 unbuilt. Own `KitEditor.tsx`, a new essentials component beside it, `looks.module.css`, the labels in `src/looks/variables.ts`, and the tests.

1. **The six choices.** Build the choices in the design table, each writing existing kit variables; add no vocabulary. Keep the list of type pairings as data, with a test that every pairing passes the save check.
2. **Every variable.** "Every variable" opens today's panels unchanged. If an edit there moves a value away from an essentials choice, mark that choice "Set by hand".
3. **The reader's override.** Add Larger text to the preview (the reader's step, through `textStyle`), so the author sees what the reader can change.
4. **After saving.** Say what the pin rule does with this save, and claim nothing it does not do.
   - **A world with a published version, where the saved kit differs from it:** "Readers see this once you publish a version on the Ready page. Books already begun keep the page they began with."
   - **A world never published:** "Stories planned from now on use this page. Titles already on the shelf may keep the page they were planned with. Books already begun keep theirs."
   - **A world holding any story with a null pin (count them):** add "A few books begun before versions existed show the newest page."

   The owner kept the rule for now (owner decision 8).

**Done:** `kit-author` and `kit-author-render` pass, plus a new essentials test. Run an impeccable critique of the editor and the 02 Laptop (keyboard only, 200% zoom) and Phone passes on it, then have the same G5 author repeat the task. **Rollback:** revert the component. Saved kits are ordinary kits.

## A6

**PM · Does an author's page help reading or hurt it?** **Requires:** B1, M3, and at least one world whose author has set its own kit (G5); A3 for step 4. The questions are asked inside the B1 and G5 protocols, which carry them (B1 step 3, G5 step 3). A6 counts their answers; it runs no interviews of its own. No new tracking of readers.

1. **Read the milestones.** From `reading_milestone`, in aggregate only, for each world and each pinned kit version (`story.world_seq` gives the kit logged at that pin), report starts, first `chosen`, `finished` and the median `page_seen` wait. Compare before and after a kit change within one world, in matched 14-day windows. With fewer than 20 starts on either side, report counts only and decide from interviews.
2. **Count the answers already recorded.** Readers' answers to "Did anything about how the page looked get in your way?" (B1 step 3), and the author's timed task and answer to "Does the page feel like your book?" (G5 step 3). Count them; do not contact readers again.
3. **The harm rule.** If a kit's editions stop before the first choice at twice the rate of the same world's previous kit, with at least 20 starts each, the author is asked to revert and the house reviews the kit. There is no experiment on readers and no random assignment of kits: an edition's page belongs to the version it pinned.
4. **First paint.** Once A3 has shipped Plain proof (35 KB of fonts), run R1's time-to-first-paragraph protocol on a phone with the heaviest kit in use against it, and report the difference.

**Deliverable:** counts, answers and one decision: keep, narrow the vocabulary, or freeze work on styling. The comparison is confounded: world, book and plot all differ. It can show harm; it cannot prove help.

## Risks

- **It may make reading worse.** Decorative choices (blackletter or uncial headings, justified text in a narrow measure, textures, slow motion) may lower legibility and finishing rates.
- **First paint may slow.** Heavier kits may slow first paint on phones, against the speed R1 measures. There is no font budget (owner decision 3): one legal kit loaded 247 KB of fonts before A1 merged identical files (finding 2) and loads 149 KB (149,472 bytes) now, against 35 KB for Plain proof.
- **Authors may spend their time on styling** instead of correcting their world.
- **Too much variety could break the series feel** (G9's own risk).
- **Drafts may all look alike**, and drift towards a generic AI look.

A2's browser checks and A6's harm rule are the guards against these. With no font budget, they are also the guard on first paint, together with A6 step 4's phone measurement and the existing `reading-first-paint` tests (`tests/reading-first-paint.test.ts`). Those tests check that the first paint wears the pinned kit and the reader's light, not how fast it arrives.

## Decided by the owner, 17 December 2026

The owner answered the questions this card raised. The numbers stay, so the card's references to an owner decision still resolve.

1. **The response to the request:** yes, harden and extend what is built, rather than a new system for styling each story.
2. **Per-title variants** (H6 "Per title"): not now.
3. **Font budget for first load:** no limit; the owner rejected the 100 KB budget. A1 still merges identical files and records each face's size and content hash, and Merriweather stays usable as a body face.
4. **A plain page that readers choose for themselves:** not now.
5. **Dark day pages:** refused at save (A1 step 5).
6. **Drafting limits:** 8 runs per author and 4 per world per UTC day, $0.60 per run; the superadmin is exempt from the run count but not from the site reservation (A4 steps 3 and 4).
7. **Site-paid drafting:** in the G5 pilot, invited authors draft on their own key only; site-paid drafting stays with the superadmin, under A4's reservation. Whether `look.draft` counts in an author's `SITE_USER_DAILY_USD` share is not needed for the pilot and returns only if the site's keys are ever granted to an author for drafting.
8. **A saved kit in a world never published:** no change now (A5 step 4 says which rule applies).
9. **A font whose licence cannot be verified:** retired from new saves; kept serving to pinned editions only on the owner's recorded decision, otherwise removed, and those editions fall back (A1 step 3).
10. **The G1 social-image font:** still open, to be decided separately from this card. Whatever is chosen, the image never uses an author's kit face. Today the route draws with `@vercel/og`'s bundled sans (`app/t/[slug]/cover.png/route.tsx` passes no `fonts`).
11. **Timing for A1 and A2:** they may run before B1 with spare capacity, never ahead of a card in waves 1 and 2.
12. **The house kits** (after the A3 design spike): five, not six. Plain proof is offered to authors as a book page, not kept for proofing. Broadsheet is dropped and Field notes kept: Broadsheet's justified 17 px body in a 30em measure read the weakest, and it was too like Field notes. The values the spike filled in where the card was silent (night inks, hair, plate directions, size, leading, measure, tracking, marks, paper, motion) are the starting point and stay open to change when A3 is built. A3's code still waits for the B1 go (the [house kits table](#the-design-shape-brief), A3 step 1).
