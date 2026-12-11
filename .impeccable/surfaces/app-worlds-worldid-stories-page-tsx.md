---
version: 1
slug: "app-worlds-worldid-stories-page-tsx"
primary_target: "app/worlds/[worldId]/stories/page.tsx"
related_targets: ["app/worlds/room.tsx","app/worlds/author-story-actions.ts"]
---

# Premise-driven stories

## Scope and mode
A dedicated author-room page under a world's Stories tab. Mode: Operate. It extends the established world-builder surface and inherits its proof-sheet ground, ink, rules, typography, and square controls. Out: reader-requested stories and public story reading.

## Audience and job
The world's author, working on the world they own. Write a one-line premise, see each requested story's state, and decide which completed story to put on the shared shelf.

## Proof and content
Real candidate rows only: the submitted premise, generated title when ready, and current state. Candidates are private to the author and authorized superadmin until explicitly published. A failed candidate offers a plain next step, not model or validator internals.

## Constraints
Preserve the established builder-room grammar: ruled sections and rows, no cards or hue. The premise is plain text, one line, up to 300 characters. Requests cost the author's key or explicitly permitted site keys. Reader asks stay separate. All page reads and mutations require server-side world authorization; candidates never enter the reader shelf before publication.

## Direction contract
THESIS: This is the author's private story desk: one premise becomes one candidate, and the author chooses when it becomes a shared title. It refuses the default of mixing personal requests with the reader's shelf.

OWN-WORLD: Inherit the builder's cool proof sheet, Schibsted Grotesk, ink-only palette, square controls, and ruled rows. No cards, shadows, or genre colour outside covers.

STORY: The author writes a premise, can leave and return while it is being planned and written, then publishes only the stories they choose. Failed work is explained without exposing internal model output.

FIRST VIEWPORT: The existing world masthead and a new Stories tab lead to a clear page heading and one ruled premise field with its character limit and a single primary request action. Below it, the world's candidate stories appear as ruled rows; each shows its premise, generated title when ready, and plain-language state. A ready row has an explicit Publish to shelf action; a published row says it is on the shelf.

FORM: Extend the existing author-room page grammar with a dedicated tab and a vertically ordered task page; no concept seed, because this is an incremental extension of the established builder surface.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
