# Engine D: cast, canon and entry points

Status: built in phase 3 (build/ph3-cast); see "As built" at the end. The casting agent (D5) has run on the paid eval set: `agent.casting` passed 15 of 24 runs on gpt-6-luna (`eval/golden/agent.casting/runs/ph5.json`); the earlier luna run in `ph4-luna.json` passed none. Part of "Book engine with an agent harness: overview and order". Needs Engine B; the casting sub-agent needs Engine A.

## Why
A reader of the Holmes world may want Holmes at the centre, in a cameo, or absent. Today canon characters are optional in the schema (CastMember.worldName nullable), the planner is only told to prefer them (src/story/planner.ts:41), keeping the three leads out of villain roles is a prompt instruction that castProblems doesn't check (src/story/casting.ts:355-358, src/story/book.ts:44-58), there is no feature-or-avoid setting, and the world's entry seats are stored but unread.

## Steps
- [x] D1 Cast settings
- [x] D2 Code checks for presence and leads
- [x] D3 Entry points
- [x] D4 Role scoring in packs
- [x] D5 Casting sub-agent
- [x] D6 Determinant-character check
- [x] D7 Pool rule
- [x] D8 Edition page: cast and entry pickers

## D1 Settings
cast: { default: leads-present | leads-central | leads-absent, presence: per entity featured | cameo | background | absent }; seat: seatId | null.

## D2 Code checks (castProblems)
Absent: never cast, never named in a brief. Featured: on stage in at least half the acts. Cameo: at most one act (INA, Hades: one conversation per visit). Leads: kept out of roles the pack marks sparesLeads unless the reader opts in. The rule moves from prompt to code.

## D3 Entry points
The chosen seat sets the protagonist's role, place and time, and the view's asOf, so nothing later in the book is visible to the story. The pack declares which roles a seat can take ("a new client at Baker Street", "Watson's locum").

## D4 Role scoring (INA, Wildermyth)
A role in the pack declares required, optional and forbidden conditions and a score expression over sheet traits, standings and tensions, evaluated by code; replaces casting.ts's hand-written per-role scoring.

## D5 Casting sub-agent (small model, Engine A tools)
Code scoring stays the first filter; the agent researches the shortlist (sheets, tensions, standings as of the entry point) and submits roles with reasons; code checks D2 and the pack's role rules.

## D6 Determinant-character check (INA, Telltale)
A featured character the reader invested in (a choice named, protected or sided with them) may not be killed, sidelined or written out later without the plan's say; continuity checks it at each act (Engine E).

## D7 Pool
Pool plans are made for default settings, keyed by world, genre, length and default cast policy. Custom cast or seat choices plan on demand behind a "your book is being set" page.

## D8 UI
Cast picker (top characters with sheet summaries) and entry-point picker on the edition page (app/t/[slug]/edition), in the page's printed option groups.

## Done when
Tests for each presence value and for lead sparing; bot-run with Holmes featured, cameo and absent.

## Risks
Strict presence rules starve the planner on small worlds: the planner may invent a character, reported in the plan as the plan already requires.

## As built
- **D1** Settings.cast and Settings.seat (src/story/cast-policy.ts, state.ts); a plan made for a custom cast records castPolicy, seat and asOf (plan.ts).
- **D2** castProblems(plan, material, rules) in book.ts, for new plans only (replay never runs it). A cameo is counted over the routes (the chapters' own cast plus the choices that bring someone on): at most one chapter on every route. A featured person is on stage in at least half the chapters whatever the reader chooses. Absent people, and people the book has not yet met at the seat, are named in no text of the plan: every string of the plan is read, field by field, so a telling's sections, a misreading or a field added later is covered (book.ts planTexts), and for a short plan the briefs of every route are read as they stand (determinant.ts routeBriefProblems). The assembled long plan is checked as well as its spine.
- **D3** The seat sets asOf for everything the story reads of the world, and in a cut read a line the world wrote (a profile, voice or device line, a sheet line, a summary, a rule, a fixed fact, the cadence anchor) is shown only if it cites passages and every one lies at or before the seat's part; a tension or an entry point that cites a later passage, or none, keeps its structure (a tension's nature, parties and part; a seat's role, part and people met) and loses its words (Lens.wholly and Lens.words in agents/tools/world.ts). The same holds for the words of a record: a fact's note, an event's or a moment's summary and the standings it leaves, what someone knows, a casting bond, a search hit (Lens.words); the record itself and a direct quotation from an early paragraph stay. Each person and place goes by the name the book has used by the seat's part (its own name, else the alias used first, Lens.shown); one the book has named in no form yet is not listed, and the name the world gives them now is on the list of names the story may not use (material.later). A seat is drafted by the model from the book, so one that cites a passage after its own part, or cites nothing, is a newcomer at its part with the people it meets (by the same names), with no text (casting.ts entryPointsOf, and the same in world_material); its text shows only if it cites passages and every one is at or before its part. What is read: the planner's world text, the casting material, the writer's voice passages and cadence anchor, the grader's cadence (world.ts loadWorldMaterial and loadCadence with asOf; telling/write.ts, grade.ts). The protagonist's line carries the seat's role (code settles it, casting.ts atSeat), the people the seat meets lead a pack role marked seat, and chapter 1 puts one of them on stage. The place and time of the opening are the seat's text, told to the planner; code cannot check them.
- **D4** Role conditions (required, forbidden) and max in the pack; the weights were already there.
- **D5** src/story/casting-agent.ts. An accepted casting binds the plan: each person picked is cast, and given the part wherever the plan's form can record one (the mystery's form records the plot's roles; a genre planned directly, every role of its pack, planner.ts carriedRoles); a part the form cannot record is shown to the planner as a suggestion, and the person is still cast. A recordable part given to no one is played by an invented person. The planner has one repair for a plan that does not keep it; a long plan that does not is refused at the spine, which has no repair yet.
- **D6** determinantProblems is checked over every route of a short plan (determinantRouteProblems, in the planners' checks). A plan of more chapters than allRoutes can list is left to the continuity check (Engine E), which asks determinantProblems of the route actually read, at each act: not built yet.
- **D7**, **D8** as above.
