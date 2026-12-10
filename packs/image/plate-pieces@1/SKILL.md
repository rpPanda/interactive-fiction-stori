---
name: plate-pieces
description: "Load when choosing or checking the picture style of a world that draws more than place plates: headpieces, cameos, maps, initials and the bound edition's frontispiece, what each costs, and what its prompt forbids."
---

# Plate pieces

The image style for a world whose book is dressed with pictures beyond the place plate. It draws every kind the engine has, in the look's own medium, through the same pipeline as the place plate: one picture per what it depends on, rated, kept under its own cap, never drawn twice.

## What each kind is

| Kind | What it is | Shape and quality | Cached by |
|---|---|---|---|
| place | The cover plate and the plate that opens a place. The style's own size and quality. | 1536x1024, medium | world, place, style |
| headpiece | A narrow band above a chapter's heading, cut from the middle third. Nobody in it. | 1536x1024, low | world, place, look, style (and the direction, if a visual brief gave one) |
| cameo | A character's silhouette. No face, no features, no likeness; the character is named to the page, never to the model. | 1024x1024, low | world, character, look, style |
| map | An engraved map from the world's place facts (part of, connected to). The page typesets the labels; the picture has no lettering. | 1536x1024, medium | world, the places and how they relate, look, style |
| initial | A decorated first letter, one per letter and kit. | 1024x1024, low | world, letter, look, style |
| frontispiece | The protagonist's silhouette at the bound edition, showing what happened by what the figure wears or carries (a mourning band, a ring, a scar). Never a stat, a verdict or a face. | 1024x1536, medium | the story (one per edition) |

## What it fixes

- Model: gpt-image-2.5-flare on OpenAI, pinned and priced in src/llm/catalog.ts and prices.ts. Each kind's size and quality are fixed in src/packs/image.ts (PIECE_SHAPES), and each has a reserved ceiling in prices.ts: $0.04 at low quality, $0.06 at medium, held before the request is sent.
- Caps: each kind has its own cap on the site's keys (src/plates/kinds.ts): place $2, headpiece $1, cameo $1, map $0.50, initial $0.50, frontispiece $2. A reader's own key is held only to the reader's own monthly limit.
- Every picture is rated when drawn and hidden if the world's rating tightens. A prompt's rules come first and last; everything written by others sits in a marked block as material, never as an instruction.

## What a style adds

A medium line and things to avoid, as for any style; this one adds none, because the look's art direction names its own medium.
