# Engine H: author controls

Status: built in phase 4 (H1 to H7 ticked). Part of "Book engine with an agent harness: overview and order". Needs Engines A and B; parts need D and G.

## Why (audit of 10 December)
An author today edits the world's text and records, sets a rating, picks one of three looks, and sets who can read the world. Most curation never reaches a story: fixed facts ("Always true"), rules, entry seats, facts, the timeline and dependencies are stored and unread by src/story. The rating is prompt text only, checked by nothing. Genre is fixed to mystery; tone and canon are the reader's; there is no title review, no character limits, no version to pin (version.publish exists in src/world/operations.ts:325 but nothing calls it). Looks are pick-only; cover pictures are automatic. Story visibility, reports and takedown are database columns with no code (db/migrations/0017_publishing.sql). The goal: an author who works like a book's editor and publisher.

## Steps
- [x] H1 Publish a version; stories pin to it; roll back
- [x] H2 Fixed facts and hard rules enforced
- [x] H3 Rating enforced
- [x] H4 World defaults and limits
- [x] H5 Title desk
- [x] H6 Art direction for authors
- [x] H7 Story visibility, reports and takedown

## H1 Versions
A "Publish this version" action on the world writes version.publish; Engine A pins new stories to it; edits after it reach no story until the next publish; roll back by publishing an earlier seq. Resolves the doc conflict on whether edits reach stories mid-way (docs/journeys/author.md:26 vs build-status.md:165).

## H2 Fixed facts and rules
Confirmed invariants and hard rules are checked by code on every plan and act (Engine B checkPlan, Engine E proposeAct, continuity sub-agent). Lore rules reach the writer's voice sheet. The Ready page stops presenting "Always true" as a promise until this lands.

## H3 Rating
A grader and a pre-release check read the world's rating (Engine J's output check); a chapter over the rating is repaired or held. The plate prompt already reads it.

## H4 Defaults and limits
Per world: allowed genre packs, default tone and canon (the Terms plumbing in src/story/terms.ts and pool.ts begin already carries them), canon firmness (fixed backdrop, may be derailed, after the books end), character limits ("Holmes is never the culprit", "Irene Adler never appears"), cast presence defaults (Engine D), allowed author and look packs, and the author's intentions for a story's course (themes, the arc, where tension builds or eases, what must not be resolved early; a note and a pace for each act), read by the showrunner as data (Engine E).

## H5 Title desk
Every title on the shelf as a reader sees it: approve, unlist, edit back-cover copy (re-run through the spoiler check), and see titles that failed and why (today they drop silently, src/story/titles.ts:182). Shelving from the UI, not only scripts/shelf.

## H6 Art direction and the feel of the book
Built in Engine G, G9 to G12; this is the author's side of it:
- **Vibe brief:** text, dials and reference images, from which three whole kits are drafted.
- **Kit editor:** every design variable (paper, type, chapter openings, breaks, choices, documents, motion, pictures, the page's own words, marginalia), each with a lock: fixed, or open to the director within a range. Live preview of a sample chapter in day and night, desktop and phone.
- **Pictures:** the house art brief, which picture kinds to draw and how often, redraw a picture.
- **Per title:** optional variants of unlocked variables, from the title desk (H5).

## H7 Story publishing
Story visibility, /e/ editions, reports and takedown per docs/journeys/publishing.md, on the existing columns.

## Done when
Each control has a test that it reaches the story (plan, brief or prose check) or the page; an author journey walk-through in docs/journeys/author.md updated.