# Part 2: Story creator

Spec. The build-step table at the end is the plan; what is built, and the status of each step, is in [docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md) and [docs/REVIEW.md](../docs/REVIEW.md) (status note), and in [plan/book-engine/00-overview.md](book-engine/00-overview.md).

A published world goes in, with a reader's settings. A finished story comes out, chapter by chapter.

It has two layers that are built and tested separately:

- **Plot** decides what happens. It produces data and no prose.
- **Telling** decides how it reads. It produces prose and cannot change what happens.

The setting comes from the world. The shape of the plot comes from a playbook. That is why a world built from detective stories can carry a romance: Victorian London is the world, and "romance with a mystery thread" is the plot.

**A story reads like a novel with choices, not a game** (the owner, 9 December 2026). Four decisions follow, and everything below is written to them:

- **Every ending is a real ending.** No losing, no game over, no early end. Endings differ (hopeful, bittersweet, dark), and each one closes the story properly.
- **Choices are felt, not shown.** They matter and later chapters remember them, but nothing is labelled with a risk or a cost.
- **Two kinds of choice, mixed:** what the protagonist does or says ("Agnes keeps the letter to herself") and where the story goes ("Follow Tench to the docks").
- **Mystery first.** Mystery is made to read like a novel in S3. Romance and other playbooks come later, in S7.

## Story settings

What a reader chooses before a story starts. A quick start asks three or four of these and defaults the rest.

| Setting | Options |
|---|---|
| World | A published world and its version |
| Plot genre | Mystery until S7. From S7, one main genre, and optionally a second as a thread |
| Tone | For example light, wry, tense or dark, inside the world's content rating |
| Length | Short story (4 chapters), medium (6 to 8), novel (11 to 14), for new plans from 10 December 2026 (stories begun before keep their counts) |
| Protagonist | Name, background, a want and a flaw, and an entry seat from the world |
| Entry point | Where and when on the world's timeline. Nothing later than that moment is visible to the story |
| Canon | Follow it, allow it to be derailed, or start after it, within what the world permits |
| Cast | Characters to feature or avoid; for a romance, who may be a love interest, or whether to invent one |
| Narration | In the source's voice or a plain one; second person or third |
| Limits | Content this reader wants left out |
| Premise | Optionally, one line of the reader's own. It is treated as data and checked like any other input |

Character creation should feel like the first page of the story, not a form.

There is no "stakes" setting, for how harshly the world treats mistakes; it was dropped on 9 December because no choice is a mistake that loses the story. Tone sets how dark the telling is, and the reader's choices decide which kind of ending they reach.

## Plot layer

### Playbooks

A playbook is the shape of one plot genre, written by hand and independent of any world. Mystery comes first and is made to read like a novel (S3). Romance, adventure and others come later (S7).

Each one holds:

- **The kind of central question.** "Who did it?" for a mystery, "Will they end up together?" for a romance.
- **Roles** with requirements: a culprit, a victim, a false suspect; a love interest, a rival, an obstacle.
- **Act structures** for each length.
- **Kinds of beat,** each with prerequisites, effects, and the threads it opens or closes.
- **Kinds of ending** and the conditions for each: hopeful, bittersweet and dark, each a proper close. A mystery's endings all tell the reader the truth; they differ in what comes of it.
- **A pacing profile:** which chapters tighten and which rest, the way a novel's do.
- **Notes for the telling:** what prose in this genre dwells on.

Hand-written playbooks are also the main defence against every story feeling the same.

### Blending genres

Later, in S7. A blend is a main playbook plus a thread:

- **The main genre** supplies the spine and the central question.
- **The thread** supplies a smaller arc of its own, with its beats interleaved.
- **Knots** tie the two together at one or two points. The love interest is a suspect; the lovers' quarrel falls on the same night as the false solution.
- **A share** sets how many chapters lean toward each.

Each thread ends with its own outcome, and the ending combines them. The case can be solved and the romance lost.

### Casting

Roles are filled from the world's characters, tensions and places, the way Wildermyth casts its heroes into plays.

- **Scoring:** each candidate is scored for a role from traits, relationships, wants and the reader's cast preferences, read from the world's character sheets and relationships.
- **Hard exclusions, in code:** the world's invariants and character limits, how firm canon is, and age. A minor, or a character of unknown age, is never cast in a romantic role.
- **No fit:** when nobody in the world suits a role, the plot layer invents a character who obeys the world's vocabulary and rules. The newcomer lives in this story only and never enters the published world.
- **Reported:** the plan records what it cast and what it had to invent.

### Premise

The plot layer drafts three premises from the settings and the casting, each with a central question, the stakes and the opposing force. The reader picks one, the way they would pick a book by its back cover, or asks to be surprised. Every premise is checked against the world before it is shown.

### The story plan

The chosen premise becomes a plan. It is data, viewable in the same viewer as the world, with the secrets hidden from the reader.

- **The central question** and what answers it.
- **The cast** and who plays which role.
- **Fixed secrets.** Whatever must be true from the start for the story to be fair is decided now and stored where the writer cannot see it. In a mystery that is the culprit, the means and the motive, and the clues that point to them. In a romance it is the obstacle.
- **The spine:** acts in order, each with a gate, a condition on the state that code checks.
- **Threads** and their knots.
- **Arcs:** multi-chapter parts inside an act, such as one case or one journey, planned like the acts. Code checks an arc's exit conditions, so a chapter cannot close one the state does not support. They are parts of the novel's plan, not event chains that fire on their own.
- **The pool:** the playbook's beats made concrete with this cast, plus the world's tensions and native situations.
- **Canon events** this story will cross.
- **Kinds of ending** that are possible, from hopeful to dark.

The spine is planned coarsely and re-planned at each gate, with detail only for the current act. Fixed secrets do not change in a re-plan.

### Checking a plan without writing a word

Because the plot is data, it can be tested with no prose calls:

- **Rule checks:** every role is cast, every gate can be reached, the length fits, no invariant is broken.
- **Fairness:** a mystery must be solvable. Every part of the solution needs enough clue beats in the pool.
- **Headless runs:** reader bots play the plot alone, picking among legal actions. Each run must reach a planned ending inside the range for its length. A route that ends early, or stops without an ending, fails the check.

This is the cheapest test in the system and should run on every change.

### The director at run time

The director carries out the plan chapter by chapter.

- **Advances the story.** Code applies the effects of the reader's choice and moves clocks. Cascade rules (a flood closes roads, which strands a merchant) are not built; they are in PLAN.md's "Later, maybe".
- **Choices are remembered.** Effects come from rules, so the world stays consistent and can say no to what it does not allow. What a choice set going shows up in later chapters, in the prose, never as a label, a score or a lost story.
- **Relationships move by rule.** Only typed events shift an axis, by fixed amounts scaled by the character's traits. Each change keeps the event that caused it, so the prose can refer back to it. A reader cannot win someone over by picking the flattering option.
- **Canon runs on a schedule.** The book's events sit on the timeline and happen unless the reader's actions remove what they depend on.
- **Three clocks.** The scene moves every chapter. Major off-screen characters move once per in-world day, when a model call lets them reflect and adjust their plans. Factions and places move more slowly still. Characters are not full agents every turn; only the two to four in the scene get full detail.
- **Picks the beats** from the pool, using the spine position, open threads and the playbook's pacing profile.
- **Paces like a novel.** The plan says which chapters tighten and which rest. The director does not send trouble in waves or on a timer.
- **Calls back.** Each chapter's brief carries callbacks to earlier choices that bear on it, so the reader feels them.
- **Cooldowns** per kind of beat and per memory, so the same sort of scene or the same grudge does not come up every chapter.
- **Handles canon** by doing one of three things each chapter: stay in the current scene, advance to a scene from the book, or write a bridge that steers back toward canon without breaking an invariant.
- **Keeps the world's invariants.** The rules a world's builder confirmed are checked against the plan and each brief, so no story breaks them.
- **Writes the brief** for the telling layer.

### How a story ends

Stories end; worlds do not. The director owns the ending, by rules in code and not by a model's sense of when things feel finished.

| Length | Target | Spine |
|---|---|---|
| Short story | About 3 chapters | Three acts of about one chapter each |
| Medium | About 10 chapters | Three or four acts |
| Novel | About 20 chapters | Five or six acts, with arcs inside them |

The length is a target, not a count. The story ends when the final gate opens, inside a range around the target. Targets and ranges are to be tuned.

- **A share of chapters per act,** with a minimum and a maximum. Short of the minimum, the gate stays shut so the setup is not skipped. Near the maximum, the plan brings the act to its turn: the next chapter carries the act's closing beat, and the choices on offer lead toward it. No timer forces it.
- **A thread ledger.** Every promise, mystery and grudge the story opens is tracked. In the last act no beat may open a new thread, and each open one is closed or knowingly left for a sequel.
- **An ending worked out from state.** The final gate reads how the central question was answered, how each thread came out, who is alive and where relationships stand. That selects a kind of ending (hopeful, bittersweet or dark) and an epilogue line for each major character.
- **Resolve only when told.** Until the final act, the brief marks the central question as must not resolve.
- **Every ending is a real ending.** There is no early failure and no game over. A dark turn, such as the protagonist being caught or ruined, is a turn in the story, and the story goes on through its acts to a proper ending, which may be a dark one. The protagonist does not die before the final act.

| Level | Closes when |
|---|---|
| Chapter | It reaches a hook |
| Arc | Its exit conditions are met |
| Act | Its gate opens |
| Story | The final gate opens and the central question is answered, at the length the reader chose |
| World | Never. The next story starts from the state the last one left |

After the epilogue the reader can start a new story in the same world with the consequences carried over.

## Telling layer

### The brief is the contract

The brief is the only thing that crosses from plot to telling. It says what happens in this chapter, with each item marked:

- **must:** a beat that has to land, a clue that has to be planted
- **should:** a callback, a character moment
- **may:** colour the writer can use
- **must not:** an unrevealed secret, a question that is not yet to be resolved

The writer decides how the chapter is built: the scenes, the dialogue, the description and the hook. It has no tools and cannot change state. The only thing that flows back is a list of incidental details it introduced, as proposals for code to check.

### Voice

A voice sheet is assembled once per story and stays the same for every chapter:

- the world's voice profile, or a plain voice if the reader chose one
- the genre's notes on what the prose dwells on
- the tone
- the point of view and tense
- a speech sheet for each character in the scene

Because events and prose are separate, a chapter can be told again in a different voice without changing what happened.

### Context and memory

The writer gets three tiers:

1. Authoritative state from the engine, always queried fresh.
2. The last two or three chapters verbatim.
3. Retrieved memories scored by recency, importance and relevance.

- **Filtered first.** Retrieval is cut down by the ledger (true now, known to this character, already revealed) and only then ranked.
- **The ledger wins.** Earlier chapters are there for voice and continuity. The prompt says the engine's facts override them.
- **Weights are tuning knobs.** Start by favouring importance and relevance over recency.
- **Reflections must cite events.** A character's conclusion is stored as a belief with the events behind it, and rebuilt from them instead of strengthened each time it is recalled.
- **No summaries of summaries.**
- **Prompt order:** voice sheet and world material first, then the story so far, then the changing slice last, so most of it is cached.

### One chapter, step by step

| Step | Layer | What happens |
|---|---|---|
| 1. Resolve the choice | Plot | The reader's choice is already a typed action with known effects |
| 2. Advance the world | Plot | Code applies effects and moves clocks |
| 3. Direct | Plot | The director picks the beats and writes the brief |
| 4. Gather context | Telling | State, recent chapters and filtered memories for this scene |
| 5. Write | Telling | The strong model streams prose from the brief |
| 6. Record | Telling to plot | A small model lists incidental new facts, naming only entities in the scene or proposing new ones explicitly. Code checks them |
| 7. Offer choices | Both | Code lists the legal actions. The model picks the three or four most interesting, mixing what the protagonist does or says with where the story goes, and words them in the story's voice, with no risk or cost shown |

Three rules hold it together:

- **Decide, then narrate.** Events are decided before the prose, not extracted from it afterwards.
- **One point of decision.** Prose and state changes both come from the brief, so they cannot drift apart.
- **Only legal choices.** An impossible choice can never be offered, because choices are picked from a list code produced.

### Quality passes

- **Sameness:** name lists, and a banned-phrase check with a rewrite pass.
- **Antagonists stay antagonists.** Models trained to be helpful soften villains. The plot decides what an antagonist does and the writer narrates it. Candidate prose models are tested on villain scenes before one is chosen.
- **Checked ahead of the reader.** A chapter generates faster than it is read, so each paragraph is checked against the content rating before it is revealed, and a failing one is rewritten. Untested.

## The reading experience

- **Reading column first:** about 60 characters wide, with everything else out of the way.
- **Short beats:** revealed by paragraph, never a typewriter effect on a whole chapter.
- **Choices that read like the book:** what the protagonist does or says, or where the story goes. No risk, cost, score or stat is shown, and no option is obviously best.
- **Consequence in the prose:** callbacks to earlier choices instead of "your choice mattered" banners, plus a quiet journal and cast panel.
- **A book's shape:** a premise chosen like a back cover, part headings that show how far in the reader is, an epilogue.
- **Each world sets its own type and colour,** and the app chrome recedes.
- **One illustration per place,** not per character.
- **Sound:** curated, licensed stems chosen by the director's mood tags, with long crossfades, opt-in on first run.
- **Waiting:** the brief for each likely choice is prepared while the reader reads, so prose starts quickly.
- **The story is the reader's:** chapters already written stay readable when a model provider is down.

The visual look is decided in a design direction round when building starts. Two looks to avoid because every AI story app lands on them: cream paper with a serif, and near-black with a neon accent.

## Testing stories

- **Headless plot runs** on every change, as above.
- **Reader bots with temperaments** for full runs with prose: cautious, reckless, cruel, completionist, and one that always stalls.
- **Novel check:** a person reads whole stories and marks anything that reads like a game: a score, a stat, a risk label, a fail state, a choice that reads as a menu.
- **Genre check (S7):** the same world, told as two different genres, must read as two different genres to a person.
- **Character probes:** each major character is written into a few test scenes and compared with the book, because one trait word on a sheet can change behaviour in ways nobody intended.
- **Grading in layers:** rule checks in code first, then a strict model grader, then a lenient one. A person looks at disagreements.
- **Prompts are versioned,** and a change must pass the suite.
- **Review loop:** after a batch of runs, a model reads the transcripts and findings and proposes changes to prompts or playbooks. A person approves them.
- **A pass rate measures regression risk.** It never replaces a rule check in code.

## A worked example

Settings: the world built from the Holmes books, mystery, medium length, tense tone. This is S3's shape.

| Stage | What it does |
|---|---|
| Playbook | Mystery supplies the spine and the question "who did it, and why?" |
| Casting | Scores the world's characters for culprit, victim and false suspect from their sheets and how they stand to each other in the book. Invents a newcomer only when nobody fits |
| Premise | Three back covers. The reader picks one |
| Plan | Four acts over about ten chapters. The culprit, the motive and the clues are fixed and hidden. Possible endings run from hopeful to dark |
| Choices | After each chapter, three or four, mixed: "Agnes keeps the letter to herself", "Follow Tench to the docks". No risk is shown |
| Director | Each chapter, picks beats for the act and writes a brief with callbacks: the letter Agnes kept comes back when someone asks about it |
| Telling | Prose in the source's first-person period voice |
| Ending | Read from state: the truth comes out every time; who is believed, who is spared and what it costs Agnes decide whether it is hopeful, bittersweet or dark |

The blend of romance with a mystery thread, with the love interest as the false suspect, is S7's shape.

## Build steps for this part

| Step | What gets added | Done when |
|---|---|---|
| S1 | A first story: minimal settings, one playbook, a fixed short spine with an ending, the brief, the telling layer, choices from legal actions, a properly designed reading page, cost logging, a test set of scenes for choosing the prose model | You finish a short story and want to start another |
| S2 | Memory: beliefs, secrets, filtered retrieval, a contradiction checker, reader bots, layered grading, the review loop | A 100-chapter scripted stress run with no contradiction the checker can find |
| S3 | Mystery as a novel: the mystery playbook made to read like a novel, casting scored from sheets, stories that read the world's relationships, premises, the story plan with fixed secrets, acts as branch and bottleneck with gates, the three lengths, callbacks to earlier choices, choices of both kinds with no risk shown, the thread ledger, endings from state (hopeful, bittersweet, dark) with no early end, invariants checked, canon handling, the director's clocks and cooldowns, headless runs | You read a medium-length mystery from one world and it feels like a novel with choices, not a game: later chapters remember your choices and the ending closes the story. Two different routes reach different kinds of ending. Headless runs: every route reaches a planned ending inside its length's range, and none ends early |
| S4 | Beta readiness: accounts, cost caps, content ratings, output checked ahead of the reader | Beta opens with one or two curated worlds |
| S7 | More genres, after S4: romance and other playbooks, blending two with knots and a share, the genre check | One world yields a mystery and a romance-led story that read as different genres, and both read like novels |
| S5 | Atmosphere: per-world type and colour, journal and cast panel, place illustrations, sound | A beta reader finishes a session without prompting |
| S6 | Publishing, stories that carry consequences into the next, typed actions checked against world rules | Someone else publishes a world you can read |

## Open questions

- **Prose quality** decides whether this works, and no plan guarantees it. Step S1 exists to find out. The prose bench (9 December 2026, `eval/prose-bench/verdict-2026-12-09.md`) chose gpt-6.1-terra at high reasoning to write chapters, with gpt-6-luna for the small calls (choices, recording). Because high reasoning keeps a reader waiting about 50 seconds for the first words, the chapter for each offered choice is written ahead while the reader reads, and the unchosen chapters are discarded. Decided by the owner on blind Sol 6.2 judgements; still open is how the choice holds up over a whole story.
- **Blending** two playbooks with knots is untested (S7). It may need hand-written rules per pair of genres.
- **Playbooks are hand work.** How long a good one takes to write is unknown, and the mystery playbook sets the quality of everything that follows.
- **Endings without losing.** A mystery whose every ending tells the truth still has to make a dark ending feel earned rather than like a lost game. Untested.
- **Casting canon characters into new roles** may not sit well with every author, which is why the world carries character limits.
- **Story lengths** and their ranges are a starting point.
- **Going back to an earlier choice** is undecided. The log makes it possible. No story fails, so it would be for curiosity about another route, not a second try.
- **Checking output ahead of the reader** depends on generation staying well ahead of reading speed.
