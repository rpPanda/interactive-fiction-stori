# Engine G: art and vibe

Status: plan only, nothing changed. Part of "Book engine with an agent harness: overview and order". Needs Engine B (pack loader); the visual brief needs Engine E's showrunner.

## Why
Today: one look per world, picked by the author from three drafts; one picture kind (a place cover per world and place); the image model, size and rules fixed in code (src/plates/draw.ts:26-48). The director can own the story's mood and art, as the one point of decision (MAI: Project Sid), inside the house style the author sets. Consequences can show in art without becoming stats (INA: Wildermyth).

## Authority
| Layer | Who decides | What |
|---|---|---|
| House style | Author or world, via the look pack | Palette, two faces, image medium, plate frame, the readability floor; fixed for every story in the world |
| Story mood | Director, at the start of a story | A variant inside the look (night or day paper, colder or warmer inks, chapter-close ornament); each passes checkLook; layout never changes |
| Visual brief | Art sub-agent proposes, showrunner commits | Per act and chapter: which headpiece or plate to draw and its direction (place, hour, weather, mood); code checks rating, no-face rule, spend cap |
| Ending | Code, from story state | Frontispiece details that show what happened |

## Steps
- [ ] G1 Fix today's look and image defects
- [ ] G2 Look packs
- [ ] G3 Image-style packs and a pluggable provider
- [ ] G4 New picture kinds
- [ ] G5 Story mood variants
- [ ] G6 Visual brief and the art sub-agent
- [ ] G7 Frontispiece at the bound edition
- [ ] G8 Caching and caps

## G1 Fixes
- Looks ask for wide landscape (src/looks/prompt.ts:59, lib/published-looks.ts) but draw.ts:124 forces square and sends 1024×1024: take aspect from the pack.
- The look editor's preview uses its own prompt (lib/look.ts:157-159) instead of the real one (src/plates/draw.ts:119): share one prompt builder.
- On a database timeout currentLookForWorld falls back to the first published look, which may be another book's (src/looks/current.ts:61): fall back to the world's own last known look or a neutral one.
- The look editor promises a redraw on publish (app/looks/[world]/LookEditor.tsx:454) that draw.ts never does: add a redraw on look change, within caps, or drop the promise.

## G2 Look packs
lib/published-looks.ts moves to packs/look/*; the Look schema (lib/look.ts) is unchanged. A look may carry a night variant (with "Reading page UI upgrade", UI-4) and mood variants (G5).

## G3 Image-style packs
{ provider, model (pinned and priced in src/llm/catalog.ts and prices.ts), aspect, quality, medium, avoid, references (R2 keys), kinds }. generateImage already takes any provider; add one beyond OpenAI once its prices are verified.

## G4 Picture kinds
| Kind | How |
|---|---|
| Place cover | As today |
| Headpiece | Per world, place and look, cached, not per reader |
| Cameo | Silhouette, so the no-face rule holds |
| Map | From place facts (part_of, connected_to) |
| Letter or document | Typeset, not generated |

## G5 Mood variants
The director picks one at story start from the plan's tone and genre pack; each variant passes checkLook; the reading page applies it through the same CSS variables.

## G6 Visual brief
The art sub-agent (Engine E) proposes, per act, the pictures to draw and their direction from the act's brief; the showrunner commits it with the act plan; code checks rating, the no-face rule and the cap before drawing.

## G7 Frontispiece (INA: "permanent, visible in art")
At the bound edition, a silhouette of the protagonist reflecting what happened (a mourning band, a ring, a scar), in the look's medium. Never a stat or verdict. Shown by "Reading page UI upgrade", UI-7.

## G8 Caching and caps
Cache by world, place, look and variant wherever possible; one picture per reader per chapter is the image version of MAI's voice-cost warning. A cap per picture kind like PLATE_CAP_USD; reader keys pay for their own as today.

## Done when
tests/plates*.test.ts pass with the new kinds; caps tested; a browser check of mood variants and the frontispiece.