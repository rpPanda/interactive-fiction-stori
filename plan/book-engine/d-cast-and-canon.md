# Engine D: cast, canon and entry points

Status: plan only, nothing changed. Part of "Book engine with an agent harness: overview and order". Needs Engine B; the casting sub-agent needs Engine A.

## Why
A reader of the Holmes world may want Holmes at the centre, in a cameo, or absent. Today canon characters are optional in the schema (CastMember.worldName nullable), the planner is only told to prefer them (src/story/planner.ts:41), keeping the three leads out of villain roles is a prompt instruction that castProblems doesn't check (src/story/casting.ts:355-358, src/story/book.ts:44-58), there is no feature-or-avoid setting, and the world's entry seats are stored but unread.

## Steps
- [ ] D1 Cast settings
- [ ] D2 Code checks for presence and leads
- [ ] D3 Entry points
- [ ] D4 Role scoring in packs
- [ ] D5 Casting sub-agent
- [ ] D6 Determinant-character check
- [ ] D7 Pool rule
- [ ] D8 Edition page: cast and entry pickers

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