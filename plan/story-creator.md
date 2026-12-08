# Part 2: Story creator

A published world goes in, with a reader's settings. A finished story comes out, chapter by chapter.

It has two layers that are built and tested separately:

- **Plot** decides what happens. It produces data and no prose.
- **Telling** decides how it reads. It produces prose and cannot change what happens.

The setting comes from the world. The shape of the plot comes from a playbook. That is why a world built from detective stories can carry a romance: Victorian London is the world, and "romance with a mystery thread" is the plot.

## Story settings

What a reader chooses before a story starts. A quick start asks three or four of these and defaults the rest.

| Setting | Options |
|---|---|
| World | A published world and its version |
| Plot genre | One main genre, and optionally a second as a thread |
| Tone | For example light, wry, tense or dark, inside the world's content rating |
| Length | Short story (about 3 chapters), medium (about 10), novel (about 20) |
| Protagonist | Name, background, a want and a flaw, and an entry seat from the world |
| Entry point | Where and when on the world's timeline. Nothing later than that moment is visible to the story |
| Canon | Follow it, allow it to be derailed, or start after it, within what the world permits |
| Cast | Characters to feature or avoid; for a romance, who may be a love interest, or whether to invent one |
| Narration | In the source's voice or a plain one; second person or third |
| Stakes | How harshly the world treats mistakes |
| Limits | Content this reader wants left out |
| Premise | Optionally, one line of the reader's own. It is treated as data and checked like any other input |

Character creation should feel like the first page of the story, not a form.

## Plot layer

### Playbooks

A playbook is the shape of one plot genre, written by hand and independent of any world. A few to start: mystery, romance, adventure.

Each one holds:

- **The kind of central question.** "Who did it?" for a mystery, "Will they end up together?" for a romance.
- **Roles** with requirements: a culprit, a victim, a false suspect; a love interest, a rival, an obstacle.
- **Act structures** for each length.
- **Kinds of beat,** each with prerequisites, effects, and the threads it opens or closes.
- **Kinds of ending** and the conditions for each.
- **A pacing profile:** where tension rises and where it rests.
- **Notes for the telling:** what prose in this genre dwells on.

Hand-written playbooks are also the main defence against every story feeling the same.

### Blending genres

A blend is a main playbook plus a thread:

- **The main genre** supplies the spine and the central question.
- **The thread** supplies a smaller arc of its own, with its beats interleaved.
- **Knots** tie the two together at one or two points. The love interest is a suspect; the lovers' quarrel falls on the same night as the false solution.
- **A share** sets how many chapters lean toward each.

Each thread ends with its own outcome, and the ending combines them. The case can be solved and the romance lost.

### Casting

Roles are filled from the world's characters, tensions and places, the way Wildermyth casts its heroes into plays.

- **Scoring:** each candidate is scored for a role from traits, relationships, wants and the reader's cast preferences.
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
- **Arcs:** multi-chapter units inside an act, such as one case or one journey, each a small state machine. Code checks an arc's exit conditions, so a chapter cannot close one the state does not support.
- **The pool:** the playbook's beats made concrete with this cast, plus the world's tensions and native situations.
- **Canon events** this story will cross.
- **Kinds of ending** that are possible.

The spine is planned coarsely and re-planned at each gate, with detail only for the current act. Fixed secrets do not change in a re-plan.

### Checking a plan without writing a word

Because the plot is data, it can be tested with no prose calls:

- **Rule checks:** every role is cast, every gate can be reached, the length fits, no invariant is broken.
- **Fairness:** a mystery must be solvable. Every part of the solution needs enough clue beats in the pool.
- **Headless runs:** reader bots play the plot alone, picking among legal actions. Each run must end inside the range for its length, or earlier in failure.

This is the cheapest test in the system and should run on every change.

### The director at run time

The director carries out the plan chapter by chapter.

- **Advances the world.** Code applies the effects of the reader's choice, moves clocks and runs cascade rules (a flood closes roads, which strands a merchant).
- **Real stakes.** Outcomes come from rules, so the world can say no, and a no carries a cost delivered in the story.
- **Relationships move by rule.** Only typed events shift an axis, by fixed amounts scaled by the character's traits. Each change keeps the event that caused it, so the prose can refer back to it. A reader cannot win someone over by picking the flattering option.
- **Canon runs on a schedule.** The book's events sit on the timeline and happen unless the reader's actions remove what they depend on.
- **Three clocks.** The scene moves every chapter. Major off-screen characters move once per in-world day, when a model call lets them reflect and adjust their plans. Factions and places move more slowly still. Characters are not full agents every turn; only the two to four in the scene get full detail.
- **Picks the beats** from the pool, using the spine position, open threads and the tension curve.
- **Paces by frequency.** It changes how often trouble comes, not how bad it is, in a build, peak and release rhythm.
- **Cooldowns** per kind of beat and per memory, so the same sort of scene or the same grudge does not come up every chapter.
- **Handles canon** by doing one of three things each chapter: stay in the current scene, advance to a scene from the book, or write a bridge that steers back toward canon without breaking an invariant.
- **Writes the brief** for the telling layer.

### How a story ends

Stories end; worlds do not. The director owns the ending, by rules in code and not by a model's sense of when things feel finished.

| Length | Target | Spine |
|---|---|---|
| Short story | About 3 chapters | Three acts of about one chapter each |
| Medium | About 10 chapters | Three or four acts |
| Novel | About 20 chapters | Five or six acts, with arcs inside them |

The length is a target, not a count. The story ends when the final gate opens, inside a range around the target. Targets and ranges are to be tuned.

- **A share of chapters per act,** with a minimum and a maximum. Short of the minimum, the gate stays shut so the setup is not skipped. Near the maximum, the director raises pressure: timers fire, opposing plans advance, and the choices on offer narrow toward the gate.
- **A thread ledger.** Every promise, mystery and grudge the story opens is tracked. In the last act no beat may open a new thread, and each open one is closed or knowingly left for a sequel.
- **An ending worked out from state.** The final gate reads how the central question was answered, how each thread came out, who is alive and where relationships stand. That selects a kind of ending and an epilogue line for each major character.
- **Resolve only when told.** Until the final act, the brief marks the central question as must not resolve.
- **Early failure.** A story can end in failure at any point. If the rules say the protagonist is caught, ruined or killed, the director moves straight to a final chapter and an epilogue, not an abrupt stop.

| Level | Closes when |
|---|---|
| Chapter | It reaches a hook |
| Arc | Its exit conditions are met |
| Act | Its gate opens |
| Story | The central question is answered, or the protagonist fails |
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
| 2. Advance the world | Plot | Code applies effects, moves clocks, runs cascade rules |
| 3. Direct | Plot | The director picks the beats and writes the brief |
| 4. Gather context | Telling | State, recent chapters and filtered memories for this scene |
| 5. Write | Telling | The strong model streams prose from the brief |
| 6. Record | Telling to plot | A small model lists incidental new facts, naming only entities in the scene or proposing new ones explicitly. Code checks them |
| 7. Offer choices | Both | Code lists the legal actions. The model picks the three or four most interesting and words them |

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
- **Choices that state their risk:** no obviously best option.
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
- **Genre check:** the same world, told as two different genres, must read as two different genres to a person.
- **Character probes:** each major character is written into a few test scenes and compared with the book, because one trait word on a sheet can change behaviour in ways nobody intended.
- **Grading in layers:** rule checks in code first, then a strict model grader, then a lenient one. A person looks at disagreements.
- **Prompts are versioned,** and a change must pass the suite.
- **Review loop:** after a batch of runs, a model reads the transcripts and findings and proposes changes to prompts or playbooks. A person approves them.
- **A pass rate measures regression risk.** It never replaces a rule check in code.

## A worked example

Settings: the world built from the Holmes books, romance as the main genre with a mystery thread, medium length, tense tone.

| Stage | What it does |
|---|---|
| Playbooks | Romance supplies the spine and the question "will they end up together?". Mystery supplies a thread: a theft, with a culprit and clues |
| Casting | Scores adult, unattached characters for the love interest. If none suits, or the reader asked for a new face, invents one who fits the period |
| Knot | The love interest is the false suspect in the theft |
| Premise | Three back covers. The reader picks one |
| Plan | Four acts over about ten chapters. The culprit, the motive and the lovers' obstacle are fixed and hidden |
| Director | Each chapter, picks romance or mystery beats by the share, and writes a brief |
| Telling | Prose in the source's first-person period voice, dwelling on glances and silences more than on deduction |
| Ending | The romance outcome and the case outcome are read separately from state and combined |

## Build steps for this part

| Step | What gets added | Done when |
|---|---|---|
| S1 | A first story: minimal settings, one playbook, a fixed short spine with an ending, the brief, the telling layer, choices from legal actions, a properly designed reading page, cost logging, a test set of scenes for choosing the prose model | You finish a short story and want to start another |
| S2 | Memory: beliefs, secrets, filtered retrieval, a contradiction checker, reader bots, layered grading, the review loop | A 100-chapter scripted stress run with no contradiction the checker can find |
| S3 | The plot layer in full: three playbooks, blending, casting, premises, the story plan with fixed secrets, gates, the three lengths, early failure, the thread ledger, endings from state, headless runs, the director's clocks and cooldowns, canon handling | One world yields a mystery and a romance-led story that read as different genres, and headless runs all end in range |
| S4 | Beta readiness: accounts, cost caps, content ratings, output checked ahead of the reader | Beta opens with one or two curated worlds |
| S5 | Atmosphere: per-world type and colour, journal and cast panel, place illustrations, sound | A beta reader finishes a session without prompting |
| S6 | Publishing, stories that carry consequences into the next, typed actions checked against world rules | Someone else publishes a world you can read |

## Open questions

- **Prose quality** decides whether this works, and no plan guarantees it. Step S1 exists to find out. The prose bench (9 December 2026, `eval/prose-bench/verdict-2026-12-09.md`) chose gpt-6.1-terra at high reasoning to write chapters, with gpt-6-luna for the small calls (choices, recording). Because high reasoning keeps a reader waiting about 50 seconds for the first words, the chapter for each offered choice is written ahead while the reader reads, and the unchosen chapters are discarded. Decided by the owner on blind Sol 6.2 judgements; still open is how the choice holds up over a whole story.
- **Blending** two playbooks with knots is untested. It may need hand-written rules per pair of genres.
- **Playbooks are hand work.** How long a good one takes to write is unknown, and the first three set the quality of everything.
- **Casting canon characters into new roles** may not sit well with every author, which is why the world carries character limits.
- **Story lengths** and their ranges are a starting point.
- **Rewind after failure** is undecided. The log makes it possible; allowing it weakens the stakes.
- **Checking output ahead of the reader** depends on generation staying well ahead of reading speed.
