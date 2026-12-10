# Engine F: per-reader world

Status: built in phase 4 (branch build/ph4-reader-world, migration 0022_reader_world.sql). Part of "Book engine with an agent harness: overview and order". Needs Engine A (pinned snapshots, world tools) and Engine E (act breaks).

Known limits:
- A world that was never published is read as having a newer edition whenever its author edits it (its pin is its latest seq), so a reader's world built before the edit is not read by plans until they update it.
- Reflection (F5) and the next-read suggestion (F7) are tried once: a failed call is not retried, and the story's world goes without that step.

## Why
What a reader does in a story should change the world for that reader, like a series of novels (INA: Mass Effect reads the last game's save when the sequel starts; Ashwell's loop and grow). Today a story never writes back and nothing carries over; plan/story-creator.md even says "the next story starts from the state the last one left", which contradicts "no story changes it". A private layer per reader resolves both: the shared world stays clean, the reader's world grows.

## Decisions taken
One continuous world per reader per world; stored with a parent pointer so separate timelines can come later; "Start fresh" offered. Everything stays subjective: standings as words, short facts with sources, no stats.

## Steps
- [x] F1 Tables and the reader's layer
- [x] F2 Allowed change types, reusing the world reducer
- [x] F3 Chronicler agent
- [x] F4 Reading the reader's world
- [x] F5 Reflection between stories
- [x] F6 Legacy heroes
- [x] F7 What to read next (story sifting)
- [x] F8 New editions of the world (rebase)
- [x] F9 Your world page; account merge

## F1 Tables (migration 0022_reader_world.sql)
reader_world (id, reader_id, world_id, base_seq, parent_id, created_at); reader_world_operation (reader_world_id, seq, kind, payload, story_id, chapter, created_at), append-only with the same trigger as operation. Added: reader_world.ended_at (one current world per reader per world), dropped (what an update left behind) and next_read; reader_world_operation.actor and cites; story.reader_world_id, chronicled_through and reflected_at.

## F2 Change types
A reader's view is the base snapshot replayed with their operations on top, through the existing reducer (src/world/reducer.ts). Their layer accepts only: fact.state and fact.revise; relationship.interact; knowledge.record; event.add; entity.add for invented characters only; sheet.set for the status field only. Each carries the story and chapter that caused it.

## F3 Chronicler (small model, at each act break and at the end)
Reads the story's recorded facts (src/story/memory) and the world tools; proposes operations, each citing a quote from the story's own chapters. What a teller other than the frame narrator said stays a claim held by that teller (fact.state with says), never a fact, unless the story confirmed it (Engine C, C4). Code checks the quote exists in the chapters, runs the safety scan (Engine J: text written by one model and read by another is data, never instructions), then the reducer. The chronicler records what the story's text says happened; it is not an automatic rule that an event with one character changes another's settings (INA: the Nemesis patent, US10926179B2, held to 2036; take legal advice before shipping).

## F4 Reading
World tools take readerWorldId. The planner and showrunner see the reader's world; briefs may carry should items ("in your earlier story…"). Built: the casting agent's tools, world material and casting read it, and so does the chapter writer, at the story's pin (a story's reader world is `story.reader_world_id`, read only where its edition holds the content the story pinned): the writer's sheet for a person on stage carries what the reader's earlier stories left true of them (a legacy hero, a chronicled fact, a claim as a claim, a reflected belief as a belief), never the story's own changes, and nothing for a story with no reader world or one that begins at a seat. A title planned from a reader's world (migration 0023, story_plan_pool.reader_world_id) is private to that reader: found by its slug, begun from and counted among recent plans by them only, and to anyone else as good as missing. A chronicle that cannot be made is counted on the story (migration 0024) and passed over after three failures, or at once when its request is over the input cap; what is written and the story's mark move in one transaction against the reader's layer as it stands, and every call of the reader's world has a deadline. A story reads the reader's world as it stood when it began (migration 0028: `story.read_world_id` and `read_world_ops`, the layer and how many of its operations) and writes its chronicle to the reader's current layer (`story.reader_world_id`): updating to a new edition or starting fresh re-points the write destination of stories not yet chronicled to their end (`chronicle_done`) and never changes what a story in progress is written from. A plan made from a reader's world keeps the layer and how many of its operations every read of its planning held (migration 0029), and the story begun from it reads exactly that, however the reader's world was updated or started fresh meanwhile; a begin locks the reader's current layer, as an update and "Start fresh" do, so it attaches to the layer that is current when it commits. How an ask stands is told to the reader whose ask it is, from one lookup scoped to them. No "should" items in briefs yet.

## F5 Reflection between stories (MAI: Generative Agents, inZOI)
When a reader starts a new story, the main characters they met reflect once: a belief citing the events behind it, rebuilt from those events, never strengthened on its own (the Generative Agents audit: repeated recall reinforces a hallucinated grudge). The world moves on a little between books.

## F6 Legacy heroes (INA: Wildermyth)
A finished story's protagonist stays in the reader's world as a character later stories can meet: PLAN.md's "a second character" from "Later, maybe", now possible.

## F7 What to read next (INA: story sifting, Felt)
At the bound edition, an agent sifts the reader's world (open tensions, unresolved claims, characters met) for a seed and proposes the next title's premise; it replaces "Next, in <world>" picking a shelf title when a good seed exists.

## F8 New editions
A reader's world stays on its base seq. "Update to the new edition" replays their operations onto the new base; ones that no longer apply are dropped and listed.

## F9 UI and accounts
A "Your world" page: each change with a link to the story that caused it, plus "Start fresh". The sign-in merge moves reader worlds as moveReaderKeys moves keys.

## Done when
Tests for the reducer with a reader layer, rebase and merge; a two-story bot-run where the first story's changes reach the second's plan and prose.

## Risks
A new injection path (story text into stored state): quote check, safety scan, reducer, limited change types. Drift over many stories: beliefs rebuilt from events, never summaries of summaries.