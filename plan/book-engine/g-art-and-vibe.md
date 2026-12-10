# Engine G: art and vibe

Status: G1 to G5 and G7 to G12 built (G1 in phase 1; G2, G3 and the G9 core in phase 2; the rest in phases 3 and 4). G6, the visual brief and the art sub-agent, is not built. Part of [the book engine overview](00-overview.md). Needs Engine B (pack loader); the visual brief needs Engine E's showrunner. Revised 10 December 2026: the author gets control over far more than colour (G9 to G12).

## Why
Today:
- one look per world, picked by the author from three drafts;
- a look is mostly colour and type: five inks, two faces, size, leading, measure, a choice mark (ledger, cameo or rule), a chapter close (three options), a plate frame and blend (lib/look.ts:16-49);
- the look editor is superadmin-only and copies JSON for hand publication;
- one picture kind, a place cover per world and place;
- the image model, size and rules fixed in code (src/plates/draw.ts:26-48).

The owner (10 December) wants an author to shape the whole feel of opening and reading a story in their world, not only its palette: design elements set while creating the world, or generated from a vibe the author describes. Because a model drafts the kit, far more of the experience can vary per world than a hand-built theme system allows. What makes that safe is a closed vocabulary that code checks.

The director can own a story's mood and art as the one point of decision (MAI: Project Sid), inside what the author allows. Consequences can show in art without becoming stats (INA: Wildermyth).

## Principle: a closed vocabulary, never free CSS or HTML
- A world's look becomes a **kit**: a set of typed **design variables**, each with a closed list of values or a bounded range.
- A model may propose any combination and an author may set any of them, but nothing outside the vocabulary reaches the page: no model-written CSS, HTML or script.
- Code checks every kit (checkKit, extending checkLook): readability floor, contrast, fonts from the curated list, motion within bounds with a reduced-motion form, asset size budgets, sanitised ornaments.
- The reading page's skeleton still holds: layout and control order never change, and no variable adds a risk, cost or outcome to a choice (DESIGN.md "The Skeleton Holds Rule"; extend its list of what a kit may change when this lands).

## Authority, with locks
| Layer | Who decides | What |
|---|---|---|
| House style | The author (or the drafter, from the author's vibe brief) | Every kit variable (G9). For each variable, the author sets a **lock**: fixed, or open to the director within a range |
| Title variant | The author, per title (optional) | Overrides of unlocked variables for one title: a cover treatment, an epigraph, a different chapter ornament |
| Story mood | Director, at story start and per act | Only unlocked variables, only within the author's ranges: night or day paper, colder or warmer inks, ornament density, reveal tempo. Each variant passes checkKit |
| Visual brief | Art sub-agent proposes, showrunner commits | Per act and chapter: which headpiece or plate to draw and its direction (place, hour, weather, mood). Code checks rating, no-face rule, spend cap |
| Reader comfort | The reader | Night reading, text size, whole chapters vs passages, reduced motion. Comfort always wins over every other layer, within the floor |
| Ending | Code, from story state | Frontispiece details that show what happened |

## Steps
- [x] G1 Fix today's look and image defects
- [x] G2 Look packs
- [x] G3 Image-style packs and a pluggable provider
- [x] G4 New picture kinds
- [x] G5 Story mood variants
- [ ] G6 Visual brief and the art sub-agent
- [x] G7 Frontispiece at the bound edition
- [x] G8 Caching and caps
- [x] G9 The kit: design variables beyond colour
- [x] G10 Vibe brief and kit drafting
- [x] G11 Kit editor for authors, with locks and live preview
- [x] G12 Ornament and asset pipeline

## G1 Fixes
- Looks ask for wide landscape (src/looks/prompt.ts:59, lib/published-looks.ts) but draw.ts:124 forces square and sends 1024×1024: take aspect from the pack.
- The look editor's preview uses its own prompt (lib/look.ts:157-159) instead of the real one (src/plates/draw.ts:119): share one prompt builder.
- On a database timeout currentLookForWorld falls back to the first published look, which may be another book's (src/looks/current.ts:61): fall back to the world's own last known look or a neutral one.
- The look editor promises a redraw on publish (app/looks/[world]/LookEditor.tsx:454) that draw.ts never does: drop the promise now; redraw on kit change comes with G11.

## G2 Look packs
lib/published-looks.ts moves to packs/look/*. From G9 on, a look pack holds a kit (with its locks and ranges), its night variant ("Reading page UI upgrade", UI-4) and its mood variants (G5).

## G3 Image-style packs
{ provider, model (pinned and priced in src/llm/catalog.ts and prices.ts), aspect, quality, medium, avoid, references (R2 keys), kinds }. generateImage already takes any provider; add one beyond OpenAI once its prices are verified.

## G4 Picture kinds
| Kind | How |
|---|---|
| Place cover | As today |
| Headpiece | Per world, place and look, cached, not per reader |
| Cameo | Silhouette, so the no-face rule holds |
| Map | From place facts (part_of, connected_to) |
| Initial | A decorated first letter for chapter openings (G9 drop caps), drawn per letter and kit, cached |
| Letter or document | Typeset, not generated |

## G5 Mood variants
The director picks one at story start from the plan's tone and genre pack, and may shift it per act. It may move only unlocked variables, within the author's ranges (G9). Each variant passes checkKit; the reading page applies it through the same CSS variables.

## G6 Visual brief
The art sub-agent (Engine E) proposes, per act, the pictures to draw and their direction from the act's brief. The showrunner commits it with the act plan; code checks rating, the no-face rule and the cap before drawing.

Built so far: the brief's schema, its checks and the draw path (src/art/brief.ts: closed lists, no free text, rating, kind caps). Deferred: the art sub-agent and the showrunner's use of it. The showrunner of phase 4 (src/story/showrunner, Engine E4) plans a part of a longer story without a visual brief; adding the `art` sub-agent as one more tool of it, and a brief in its answer that code checks with this schema before anything is drawn, is a later step that waits on the paid showrunner eval.

## G7 Frontispiece (INA: "permanent, visible in art")
At the bound edition, a silhouette of the protagonist reflecting what happened (a mourning band, a ring, a scar), in the look's medium. Never a stat or verdict. Shown by "Reading page UI upgrade", UI-7.

## G8 Caching and caps
- Cache by world, place, look and variant wherever possible. One picture per reader per chapter would be the image version of MAI's warning that voice costs dwarf text costs.
- A cap per picture kind, like PLATE_CAP_USD; reader keys pay for their own, as today.

## G9 The kit: design variables beyond colour
The vocabulary, grouped. Each variable has a closed set of values or a bounded range, a default, and a lock (G11). The drafter proposes values; the author sets and locks them.

| Group | Variables (closed values or ranges) |
|---|---|
| Paper | Ground and leaf inks (today); texture: none, laid, wove, vellum, fog grain, foxing, from a small set of tileable images or CSS noise within a size budget; page vignette strength; margin proportion |
| Type | Heading and body faces from the curated list (today); size, leading, measure (today); justification: ragged or justified with hyphenation; paragraph style: indented or spaced; first line of a chapter: plain, small caps, or letter-spaced capitals; heading case and alignment; figures: old-style or lining |
| Chapter openings | Chapter number: word ("Chapter Two"), Roman, Arabic, or ornamental; initial: none, raised cap, dropped cap (2–4 lines), or a decorated initial image (G4); epigraph: none, from the source book (an address the builder can cite), or invented in the world's voice; headpiece: none, rule, ornament, or picture (G4) |
| Breaks and closes | Scene-break mark: blank line, asterism, three dots, a fleuron, or a custom ornament (G12); chapter close (today's three, plus ornaments); section marks for changing narrators (Engine C), styled per form |
| Choices | Choice mark (today: ledger, cameo, rule) plus manicule, seal, numbered, or index tab; legend wording style (question, or the protagonist's name as a heading); the told line's style |
| Documents | Per form (letter, diary, telegram, testimony, newspaper cutting, case file): paper tint, rule style, the heading block and signature layout, all from fixed templates (feeds "Reading page UI upgrade", UI-9) |
| Motion | Arrival: band flood (today), ink wash, fade from paper, or none; passage reveal: rise (today), fade, or ink-bleed; tempo: slow, measured, brisk. Bounded durations; every value has its reduced-motion form |
| Pictures | Image medium and art direction (today), plate frame and blend (today), how often pictures appear (per place, per part, per chapter, within the caps), cover treatment |
| Words of the page | The page's own nouns, chosen per world from short checked lists or written by the drafter within a length limit: the journal's name ("Casebook", "Commonplace book", "Diary"), the Continue control ("Turn the page", "Read on"), the end line ("Finis", "The end."), the running head's content. Never a word that implies a score, risk or verdict |
| Marginalia | Footnotes in the frame narrator's voice (an editor's note), on or off; who's who styling in the margin on wide screens |

Rules for the vocabulary:
- Adding a value is a code change with tests, never something a model or author invents.
- Each value is drawn and checked once in DESIGN.md's reading-page section before it ships.
- A kit costs at most three font files on first load and a fixed asset budget (textures, ornaments), checked by checkKit.

## G10 Vibe brief and kit drafting
- **Author input:** a vibe brief: free text ("rain on gaslit cobbles, the hush of a consulting room"), a few dials (warm–cold, plain–ornate, airy–dense, era from the world's period, light–dark), and optional reference images. Treated as untrusted text and checked (Engine J).
- **Drafting:** src/looks/draft.ts grows from three palettes to three whole kits, drafted from the brief plus the world's profile, voice and devices, each passing checkKit or repaired once. Each draft explains its choices in one line per group, so the author sees why.
- **Generated, then owned:** an author can take a draft whole, mix variables across drafts, or set any variable by hand. Whatever they set is logged as a world operation (kit.set, kit.lock), undoable like look.set today.
- **No author input:** the drafter works from the world's profile alone, as today.

## G11 Kit editor for authors
- Open the look editor (app/looks/[world]) to the world's author (today superadmin-only).
- One panel per group in G9. Each variable shows its value, its lock (fixed, or open with a range for the director), and a one-line effect.
- **Live preview:** a real sample chapter from the world's voice, with a choice, a scene break, a letter and the bound-edition page, in day and night, desktop and phone. The preview uses the same components as the reading page, so what the author sees is what readers get.
- Saving runs checkKit; a failing kit names the variable and the rule ("body ink on leaf is 3.9:1; the floor is 4.5:1").
- Changing art direction offers to redraw the world's pictures, within the caps (replaces the dropped G1 promise).
- **Per-title variants:** the title desk (Engine H5) can override unlocked variables for one title.

## G12 Ornaments and assets
- **Curated library first:** a set of public-domain fleurons, rules, manicules and frames as sanitised SVG.
- **Generated ornaments:** the image pipeline may draw raster ornaments and initials in the kit's medium. An SVG may come from a model only after a strict sanitiser (paths and basic shapes only; no script, foreignObject, external references or event attributes) and a size cap.
- **Textures:** small tileable images from the image pipeline or CSS noise, within the asset budget, stored in R2 like plates.
- **Checks:** every asset passes the rating check; ornaments carry no text.

## Done when
- tests/plates*.test.ts pass with the new kinds, and the caps are tested.
- checkKit has tests for each group's bounds and for the reduced-motion forms.
- Kit operations replay and undo.
- The editor's preview matches the reading page in a browser check, including night mode and a phone.
- The two live worlds get hand-tuned kits ("Fog proof", "Silhouette") that read at least as well as today.

## Risks
- **Too much variety breaks the series feel.** The way-in (shelf, covers) stays the imprint's; kits dress only the inside of a book, as DESIGN.md already says.
- **Performance from fonts and textures:** the asset budget in checkKit.
- **Model-made assets as an injection or rating risk:** closed vocabulary, sanitiser, rating check.
- **Authors locking everything** leaves the director no room for mood: the editor shows which variables the genre pack expects to vary.
