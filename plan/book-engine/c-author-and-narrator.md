# Engine C: author and narrator

Status: C1 to C9 built in phase 3 (branch build/ph3-telling): the profile, sections, forms, claims, four author packs, checks and reader settings, with mock-model tests. Review fixes (phase 3): the planners may write sections (story.plan v13, story.plan.<genre> v5, with documents a section reads), claims are confirmed on the recorder's typed verdict (story.memory.record v6) that code then holds to provenance (the chapter's own words, one section, a teller who is no party to the claim), outcomes are keyed by the action that produces them, route knowledge is checked on each route, and a story records narration only when the reader changed it, so the rest stay on writer v11. Not yet done: the paid prose bench per author and narration combination (eval/prose-bench/telling.ts has the specs), the browser check of marks and forms (UI-9), and offering second person and present tense on the edition page (app/t/[slug]/edition/terms.ts, OFFERED_PERSONS and OFFERED_TENSES). Still open at c94ad91: both lists hold only third person and past tense. Part of [the book engine overview](00-overview.md). Needs Engine B (packs, plan v3). Revised 10 December 2026: narrator and author can change within a chapter, and a narrator can be a third party.

## Scenes inside a chapter (10 December 2026)
A story begun with the scene form (`settings.scenes: 1`) has chapters of three or four scenes, at the upper end of a novel's chapter (the genre pack's `pacing.chapterWords`). Choices still come only at the chapter's end. Code divides the chapter's brief among the scenes (src/story/scenes.ts, `brief.scenes`); the writer writes one scene per streamed call, given the chapter's brief, the scenes so far and its own scene brief (`telling.chapter` v13, or v14 under the telling profile). Code sets the scene break between scenes (a stored `@break` paragraph, which the page already sets as the kit's scene mark).
- **A section is a scene.** A chapter told in two or more sections has one scene for each, in the section's voice sheet, opened by the section's own mark (a heading, a form's marks, else the break), so a scene break and a section boundary are the same place and claims, the grader and the reading page read sections as before. A chapter told in one piece has the pack's three or four scenes; a chapter with a single section is written in one call, as before.
- **Live and held.** A live chapter stores each scene's paragraphs as they complete and polishes each scene as it ends. A held (written-ahead) chapter writes every scene in memory, is polished once, passes the one release gate (contradiction check and repair, output check and repair) and is stored by the one fenced write. Where each scene begins is kept beside the paragraphs (`story_chapter.scene_starts`, in the same fenced write), never read back from the text, whose headings and marks are the model's; a resumed writer keeps every paragraph stored and goes on after them. A call that fails is retried from its scene; the chapter's attempts are counted over all its scenes.
- **Not yet done:** the paid bench of one call against scenes (eval/prose-bench/scenes.ts has the writers `terra-long` and `terra-scenes` and the checks).

## Why
Through a book's lens, who writes it and who tells it are the first choices, and a novel can change both inside one chapter: a diary entry, then a witness's account, then the frame narrator picking up the thread. Today:
- four telling modes, set per story or per chapter (close, alternating, narrator, time-jumps; src/story/plan.ts:113-165);
- tense hard-coded past (src/story/telling/context.ts:99);
- pool plans always third person (src/story/pool.ts:22);
- "author" is only the source book's voice;
- a chapter has one voice from start to end.

## Owner's requirements (10 December)
- The narrator and the author can change within a chapter, not only between chapters.
- A narrator can be a third party: someone who tells the story without being its protagonist or a mover of its plot, such as a witness, a bystander, a landlady, or an editor compiling papers.

## Steps
- [x] C1 Tellers: who can narrate, and how they know
- [x] C2 Telling profile with sections inside a chapter
- [x] C3 Writer and voice sheets per section
- [x] C4 Narrator reliability, and accounts recorded as claims
- [x] C5 Retrospective telling and foreshadowing
- [x] C6 Forms: letters, diaries, case notes, testimony
- [x] C7 Author packs, and authors nested in a frame
- [x] C8 Checks: knowledge, presence, deliberate switches vs head-hopping
- [x] C9 Reader settings

## C1 Tellers
A teller is anyone who can narrate a stretch of the story:

| Kind | Who | Example |
|---|---|---|
| protagonist | The reader's character | "I kept the letter to myself." |
| cast | A cast member with a part in the plot | The second viewpoint in an alternating story |
| third party | Someone outside the plot's moving parts: a world character or an invented one, never a suspect or role-holder, never choosing | Mrs Hudson on what she saw from the stairs; a cab driver's statement |
| chronicler | An in-world author writing it up after the fact | Watson's account |
| frame | An outside voice that presents the material | An editor compiling papers; an omniscient narrator |

Each teller has:
- **how they know:** witnessed (on stage), told by someone (who and when), read in a document, or omniscient (frame only);
- **when they tell it:** at the time, or looking back, with the distance;
- **reliability** (C4).

A third-party narrator never chooses. Choices stay with whoever acts in the next chapter (actorOf in src/story/plan.ts), whoever narrates.

## C2 Telling profile with sections
The profile replaces plan.telling.mode; the four current modes convert into it. A story has a default telling; a chapter may override it; inside a chapter the brief can hold **sections**, each with its own telling:

```
Telling = {
  author:   { pack, voice? },                     // C7
  narrator: { teller, person: 1 | 2 | 3, tense: past | present,
              distance: close | middle | far, vantage: immediate | retrospective,
              reliability: reliable | partial | unreliable },
  form:     prose | letter | diary | case-notes | testimony | document
}
Story.telling            = default Telling, plus a frame teller if any
Chapter.telling?         = override for the whole chapter
Brief.sections?          = [{ telling, covers: must items this section lands, knower, howTheyKnow, mark }]
```

- **Who plans sections:** for short stories the planner; for long ones the showrunner (Engine E), per act. The chapter brief (code) turns them into the brief's sections.
- **Limits from the genre pack,** so switches read as design rather than restlessness: at most about 3–4 sections a chapter, a minimum length per section, and which switches the genre favours. Mystery: several witnesses telling one event (the Rashomon pattern); epistolary romance: letters alternating with a narrator.
- **mark:** how the page shows the switch. A scene break, a heading naming the teller ("Mrs Hudson"), or a document's own form (a dated letter). Never a label that explains or judges.

## C3 Writer
- src/story/telling/context.ts and prompt.ts build one voice sheet per section from its teller and author pack. The cadence anchor and world voice remain the default author (world-voice@1).
- The chapter stays **one streamed call** with section boundaries in the brief, so the first paragraph still arrives quickly.
- If the prose bench shows voices bleeding across sections, sections in a different form or author pack are written as separate calls in order. Decide by the bench, not up front.
- Stock-phrase checks and polish (src/story/telling/polish.ts) run per section with that section's voice sheet.

## C4 Reliability, and accounts as claims
- **Misreadings:** the plan says which reveal a teller gets wrong, how, and where it is corrected. The director passes them to the brief as may items for that section. The spoiler check allows a misreading, never the answer.
- **Knowledge per section:** each section's knower is its teller. Engine A's world tools and the story's facts are filtered to what that teller could know by how they know it, so a third party on the stairs can't report the whisper in the study.
- **Accounts as claims:** what a non-frame teller states is recorded by story memory as a **claim** held by that teller, not a fact. This reuses the world's claims model (`says`, `toldBy`). A claim becomes a fact only when narration or a second teller confirms it. Two witnesses telling one event differently is then data the director and the ending can use, not a contradiction for the checker to flag.

## C5 Retrospective telling
With a retrospective vantage, a teller may foreshadow ("had I known…") only with items code puts in that section's brief, never invented ones. leaks.ts checks them like any brief item.

## C6 Forms
- Each section's form comes from the brief. The writer prompt has a variant per form: letter, diary entry, case notes, testimony (a statement taken down, question and answer), document.
- Choices are worded for the form of the chapter that follows ("what Agnes writes back").
- src/story/telling/typeset.ts and the reading page render each form's parts: salutation, date, signature, the statement's heading, the editor's note. See [reading UI plan, UI-9](../reading-ui-upgrade.md).

## C7 Author packs and nested authors
- **Packs:** world-voice@1 (today's behaviour), gothic@1, hardboiled@1, comic@1, chronicler@1. Each holds voice notes, what the prose dwells on, preferred and banned phrases, and sentence and dialogue cadence ranges. None imitates a living author.
- **Author per section.** A story's author is the frame. A section may carry its own author voice when its teller writes it: Agnes's diary in her own hand inside a hardboiled frame; a gothic letter inside the world's own voice. The frame author's pack sets what holds throughout (rating, house style, banned phrases); a section's voice adds to it and never overrides those.

## C8 Checks
- **Presence:** a teller who "witnessed" must be on stage in that scene (the brief's present list). One "told by" names a teller who met them. A document must exist in the story's facts.
- **Knowledge:** a section's must items must be knowable to its teller (C4). The plan checker refuses a section that asks a teller to report what they could not know.
- **Deliberate switches vs head-hopping:** a switch happens only at a section boundary. Inside a section the viewpoint holds. The grader's head-hopping check (see the prose-quality plan, item 7) treats a section boundary as legitimate and anything else as a fault.
- **Limits:** sections per chapter and minimum section length, from the genre pack.

## C9 Reader settings
The edition page offers the default narration (person, tense, teller kind where the world allows it: protagonist, a chronicler such as Watson, a third party) and the author. Settings carries them; pool plans are made for the defaults (Engine D's pool rule). Sections within chapters are the planner's or showrunner's to place, not a reader setting.

## Done when
- Prose bench per author and narration combination, including a chapter with three sections in different tellers and forms.
- Stock-phrase and length checks pass per section.
- The blind judge rates no combination worse than baseline and finds no voice bleed between sections.
- A test that a third-party section never reports what its teller could not know.
- A browser check of section marks and each form's layout.

## Risks
- Second person and present tense raise the stock-phrase rate: bench before offering them.
- Unreliable tellers can leak by omission: leaks.ts reviews misreadings and claims with the solution in hand.
- Too many switches read as restless: the pack's limits and the judge guard it.
- One streamed call with several voices may blend them: separate calls per section are the fallback (C3).
