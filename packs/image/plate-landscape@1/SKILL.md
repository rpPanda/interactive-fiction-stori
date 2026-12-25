---
name: plate-landscape
description: "Load when drawing, pricing or choosing the picture style of a world's place plates: which model, size and quality they are drawn with, and what a style may ask for."
---

# Plate landscape

The image style every world uses until it names another: the place plate on a title's cover and in the reading page, drawn once per world and place.

## What it fixes

- Model: gpt-image-2.5-flare on OpenAI, pinned and priced in src/llm/catalog.ts and prices.ts.
- Size and quality: 1536x1024 (three across to two high) at medium quality. The reading page's plates are column wide and a cover crops the sides, so the place stays in the middle two thirds.
- One request can cost at most the ceiling prices.ts reserves for this size and quality; the spend caps hold it before it is sent.
- Kinds: place pictures, and the private memory picture of a selected chapter, drawn only while the server's MEMORY_ART_LIVE switch is 1 (docs/rx/chapter-illustrations.md). Headpieces, cameos, maps and initials arrive with their own picture kinds.

## What a style adds

A style may add a medium line and things to avoid. Both are added to the look's art direction and the picture rules; this style adds none, because each look's art direction names its own medium. References are R2 keys of pictures to draw from; no provider takes them yet, so none are listed.
