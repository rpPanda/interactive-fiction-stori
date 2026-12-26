# RX work orders

Use the [board](README.md) for dependencies and [verification](verification.md) for mandatory evidence. Attach the relevant [experience contract](experience.md) sections to every dispatch. `Read/` below means `app/t/[slug]/read/`, `Edition/` means `app/t/[slug]/edition/`, `Candidate/` means `app/worlds/[worldId]/stories/[candidateId]/`. Paths are literal; quote brackets in shell. Named new files are suggestions only when no existing owner fits. All cards own their assigned focused tests. Do not have multiple workers edit the same spec. Lead sequences any shared file handoff. L0 and L9 are in the board and Z.

## Waiting and reading

### F1 — make the wait reproducible

Own `app/samples/[slug]/read/page.tsx`, the smallest sample-only fixture module needed and its test. Read sample state handling in `Read/Reader.tsx`, `lib/story.ts`, `tests/waiting-type.test.ts` and `tests/reading-part-end.test.ts`.

1. Inventory current sample states (`turn`, `slow`, `offline`, ending) and what they fail to simulate. Record actual local URLs. Use existing synthetic sample content and a deterministic chosen path.
2. Provide a test-only sequence for a fast ready, pending choice, same wait becoming a partial chapter, completed chapter, delayed offer, part break, failed/blocked, closed and empty first opening. Supply art available/absent/broken and a known document. Include one sibling-only name and a future paragraph as exclusion controls. Use fake time. Prefer runner/browser fixtures over more product routes.
3. Expose the same input shape to author preview and W5 via an approved sample-only import. Never import fixtures into production reader code or add public query triggers to a real title. If plumbing in `Reader.tsx` is needed, hand exact props to W5. Prove no writes, actual start requests or real image calls. Deliver F.

### W1 — one waiting decision

Own `lib/waiting-scene-state.ts` and assigned transition spec; read `Reader.tsx` near `pending`, `blank`, `askedFrom`, `awaitingOffer`, `longWait`, `canContinue`, `liveNote` and `atLiveReadingEdge`. No JSX.

1. Reproduce that `!allSet` can remove the ready scene and `set === 0` excludes long mid-chapter waits. Preserve existing tested API until W5 switches callers; remove superseded behavior at handoff.
2. Implement the priority and timing table in §4. Return a single phase, reason, next threshold if any and return destination kind, using current engine readiness. Keep “data arrived” separate from “reader may see a passage”. Use pure transitions, deterministic milliseconds, no hook, clock or storage in the helper.
3. Define how W5 latches an engaged wait and keeps its first unread target even if another response arrives. Clear on explicit return, new edition, rejection or terminal state. Export the exact tested examples to W5. Pass W.

### W2 — fine motor and rendering behavior

Own `Read/FogEffect.tsx`, `LanternEffect.tsx`, `CandleEffect.tsx` and any effect-local CSS. Read `WaitingEffect.tsx` and shared CSS; coordinate the `touch-action` rule with W4. Keep the activation ref and supported props compatible.

1. Let vertical drag scroll and pinch zoom work. Use tap plus optional horizontal drag with `pan-y pinch-zoom`; never prevent default page scroll globally. Release local pointer state on cancel, lost capture, blur and unmount. Keep a normal keyboard button action.
2. Stop frame scheduling while hidden, offscreen, paused, motion-reduced or obscured by a modal. Resume one loop when eligible. Reuse a visibility observer if available. Clean up observers, listeners and frames. Preserve drawn state on pause where possible. Keep the current pixel-ratio ceiling. Repaint static content once on resize or image decode.
3. Provide safe static behavior without canvas, for broken art, and under forced colours. Keep candle names, keyboard and pressed state accurate. Report prop requirements for W4/W5. Pass M with real browser evidence on integration if standalone fixtures cannot render.

### W3 — derive safe interlude content

Own a small pure selector next to `Read/kit-marks.ts` or extend it. Read `recapOf`, `whoIs`, `PartEnd`, `lib/story.ts`, `tests/reading-whos-who.test.ts` and `tests/reading-kit-sections.test.ts`. No new server endpoint.

1. Accept the already filtered read boundary, confirmed chapters, known journal names and shown place/plate references. Never assume all `view.chapters` were read. Resolve names through existing display helpers. Keep typed sections intact. No keyword matching, fabricated paraphrases or hidden branches.
2. Return only the entries needed for §4: last suitable compact passage, last read letter, known people with entry keys, visited stops in reading order, up to four recent records. Use an existing whole paragraph that fits; if none, use the told line or omit. Do not compute new fact relationships. Keep the current branch separate from optimistic selection.
3. Test an unrevealed suffix, alternate route and missing names/images. Pass S. Supply W4 exact fields, empty-value meanings and examples.

### W4 — build the leaf

Own `Read/WaitingType.tsx`, `WaitingEffect.tsx`, `waiting-type.module.css` and dedicated interlude presentation if needed. Preserve `app/w/[world]/Another.tsx` planning call. W2 owns effects. Split into shell then activities if needed.

1. Implement controlled render from the parent's phase, mode, effect, safe material and callbacks. Keep chapter vs planning behavior explicit. No polling, timing or knowledge derivation. Use existing reader tokens, native buttons/disclosures and one visible status source. Parent owns announcements. Do not clear the scene inside a button before focus is transferred.
2. Implement quiet and memory first, then casebook/letters/journey/collection per §4 using existing journal and marks. Give an action only when it has content. Keep control order stable, one activity at a time. Do not add six tabs. No blank scene rectangle without a valid image. Use stable image dimensions, handle load failure and `off`, avoid an oversized blank first view. Preserve the existing planning effect when no chapter data exists.
3. Expose explicit engage, skip, pause, open-person, recap and return signals. No arbitrary activity-dependent network calls. Pass I. Hand W5 a literal prop example for waiting, ready-while-engaged and empty. Coordinate final CSS from W2.

### W5 — integrate the live path (lead)

Own `Read/Reader.tsx`, `read.module.css`, minimal `KitParts.tsx` and `Journal.tsx` connection, and shared state spec after handoff. Read `Read/actions.ts`, `keep-place.ts`, `lib/waiting-scene-state.ts`, `tests/reader-live-edge.test.ts`. No changes to transport cadence, retry ownership or release rules.

1. Trace every wait: first open, choice submission/acceptance/refusal, pending part, unclosed passage, show-all, offer, failed, blocked and closed. Replace divergent display checks with W1; keep the existing verified reveal logic. Render one status and one action group. Compose part-end content once. Reuse present `waitNote` links and single live region. Remove superseded timers only after checking samples and announcements.
2. Track the actual wait start and next threshold with cleanup. Hold stable keys across the same request. Preserve optimistic choice reconciliation and same-key retries. Use W3 with already-revealed data, W4 with the legacy default effect until E2. Preserve `Another` and existing samples. Deactivate effects behind modal/hidden/offscreen pages.
3. Record the first unread target before replacement. If engaged, maintain focus, show readiness and keep the return action through complete responses. Pass a stable opener to the journal. On return target meaningful content with `tabIndex=-1` where needed and scroll it into view; obey reduced motion. If a focused element would disappear, provide a logical successor. Do not take focus from another control or auto-scroll earlier readers. Preserve saved paragraph, next passage, choice shortcuts and ending.
4. Connect sample fixture inputs solely on the existing sample path. Run W,I,H and existing live-edge, waiting, part-end and ending tests. Reviewer reproduces J1, including chapter arriving while the journal is open.

### W6 — colour the scene from the book

Added after W2 and W4 were built; it does not reopen them. Own `Read/{Fog,Lantern,Candle}Effect.tsx`, `waiting-type.module.css`, the scene variables in `interlude.module.css`, and focused tests. Do not change `Reader.tsx`, the wait's states, gestures or layout. Contract: experience.md §4 Colour.

1. Give the scene two roles, dark and light, that keep their meaning at night. On the reader's page `interlude.module.css` already sets `--wait-paper` and `--wait-ink` from `--leaf` and `--ink`, but those swap brightness at night: `CandleEffect` shades the picture with `--wait-ink`, so at night its shade would be pale and its wax dark. `LanternEffect` ignores both and paints a fixed `rgba(10, 13, 22)`.
2. Repaint when the colours change. `FogEffect` reads its two colours once, when its effect starts. Follow the reader's night setting and, under "auto", the device's; repaint while paused and under reduced motion too, keeping wipes, the lantern's place and lit candles.
3. On `/w/[world]`, `Another.tsx` still shows `WaitingType` with fixed inks per genre. Remove those and use that page's greyboard and ink. That page has the global `--ink` but not `--leaf`, `--ink-2` or `--hair`, so give each role a fallback, including the scene's top rule.
4. Keep only the flame's warm light as literal colour. Pass the colour cases in I.

## Publishing and presentation

### P1 — validated experience vocabulary

Own a small shared `lib/reading-experience.ts` or nearest equivalent and a dedicated pure spec. Read `lib/kit.ts`, `kit-vocab.ts`, `published-looks.ts`, `kit-mood.ts`, `Read/kit-marks.ts`, `src/looks/author.ts`. No database or UI edits.

1. Define V1 as in §5 with existing schemas and closed values. Keep browser-safe data separate from server catalogs, fonts and model code. Validate recipe IDs, distinct positive in-range chapter numbers against the plan at save, no selected list on off/existing, and no unsupported effect in quiet. New malformed input fails; legacy absence maps to a separate safe default.
2. Compose the seven recipes with existing kit groups. Preserve valid locks, art style and safety floors. Validate all effective combinations during construction and on save. One pure resolver supplies author preview and reader. Do not mutate shared kit objects. Retain the fallback genre mapping in one place.
3. Supply sample input/output for inheritance, a custom story, legacy, reduced motion and an invalid draft. Pass P. Send typed contracts to W4, A1, D1, G1.

### A1 — author controls

Own candidate-local `ReadingExperienceForm` and its CSS/test. Read `app/looks/[world]/KitEditor.tsx`, `VariableRow.tsx`, `controls.tsx`, `src/looks/draft.ts`. Do not write the candidate page, preview, publish action or world log.

1. Build §2 as a controlled local draft, starting with inherit/custom, preset radio samples and one-line effective summary. Expose fine-tuning through compatible existing controls; never mount a second editor that saves the world. Keep the last valid preview on invalid input. Include separate illustrated-world frequency, identity permissions, and explicit cover independence. Hide selected artwork until G4.
2. Show authorized suggestions and explanations, pending/failed/budget-unavailable behavior and manual fallback. If candidate-local drafts require a new action, have the lead schedule A1.1 with server-only ownership: reuse existing access, schema, limits and approved model adapter; return three validated suggestions without world writes; stub success, denial and failure. No new spend or separate generator. If blocked, mark that feature incomplete and retain world drafts.
3. Emit draft, dirty, validity and save intentions to A3. Test switching and cancel, no unintended changes, keyboard radios and unavailable suggestions. Pass A locally; full save evidence with A3.

### A2 — safe, representative preview

Own preview-only component and style in `Candidate/`; inspect `app/looks/[world]/preview/LivePreview.tsx`, existing preview helpers, `Read/KitParts.tsx` and sample reader. No global settings writes.

1. Reuse actual rendering components and P1 tokens with F1 inputs. Use a scoped preview root, read-only adapter or existing isolated preview. Never mount a real live edition to simulate preview. If an iframe is used retain origin/source checks, accessible title and preview-only state.
2. Build §2 preview controls. Use the reviewed opening when authorized. Show labeled synthetic choices, part transition, ready return and ending. Make it possible to jump to 0, 5, 20, 45, 75 and 120 seconds and ready without waiting. Preserve preview controls outside book focus order. Explicit reset. Keep preview and author scroll independent where practical.
3. Prove no persistence, generation or reading events. Compare a matching recipe and same excerpt against sample reader computed appearance. Pass V.

### D1 — persistence (lead-supervised)

Own the allocated additive `db/migrations/` file, shared `src/story/` experience access module and focused DB spec. Lead handles `src/db/types.ts`. Read `src/story/author-story.ts`, `pool.ts`, `src/looks/current.ts`, existing deletion/export paths and AR E1/E2. Use database-changes.

1. Check for suitable immutable storage before adding columns. Record chosen keys, authorization, old-row interpretation, row-lock order and compatibility. Follow §5. Keep draft, exact published pool reference and begun edition distinct. Make historical lookup independent of later mutable defaults.
2. Implement validated read/write helpers accepting the caller's transaction. Do not create a second transaction for a partial publish/start. Reject stale revision; never revive a deleted candidate. No bulk backfill or destructive downgrade. Address export, erasure and ownership lifecycle for new records. Add no private data to shared plans or public catalog entries.
3. Pass D on an empty and populated scratch DB. Provide D2 and D3 exact signatures for candidate revision, title lookup, edition pin, absence and invalid versions. Provide a compatible code rollback and data-preservation procedure.

### D2 — save and publish atomically

Own `src/story/author-story.ts`, `app/worlds/author-story-actions.ts` and candidate-specific tests. Coordinate AR A3. Read `requestAuthorStory`, `candidateOpening`, `publishCandidate` and existing cover decisions.

1. Load authorized draft by both candidate and world. Add save to existing action conventions; server validates author/admin, ready/unpublished state, expected revision, supported chapter bounds, kit checks, selected mode availability, pinned world and current rights. Return typed field/conflict states. Preview never saves. No mutation of unrelated world settings.
2. Under existing publish lock, compare revision, resolve effective kit against approved pin, persist validated frozen snapshot with exact publication link. Preserve all existing opening checks, cover choice, issued title, private eligibility and retry behavior. A failure rolls back every related write. Publishing twice cannot create a second title.
3. Prove cross-world/ordinary-reader denial, stale save, failed publish, reentry and unchanged legacy behavior. Return sanitized props, errors and action types to A3. Pass D,A server cases.

### D3 — enforce ownership at start

Own `src/story/pool.ts`, `src/story/mood.ts`, and a narrow title-policy projection near `src/story/titles.ts` if needed. Inspect `service.begin`, `startFromTitle`, `templateOf`, `canonToBegin`, `narrationToBegin`, `src/story/ask.ts`, `Read/actions.ts`. Lead owns any shared `service.ts` edits.

1. Identify requested titles through authoritative DB linkage; show evidence for catalog, author, private and reader-requested examples. Resolve a safe display policy for the form and enforce that same policy using trusted records inside `startFromTitle`. Preserve earlier begin-key replay, transaction locking and all world and template checks. A direct conflicting term gets existing bad-terms behavior. Normalize omitted terms to the approved telling. Do not bypass eligibility.
2. Compare verified template and proposed settings, including narrator defaults, person and canon. Preserve accepted opening reuse where valid; refuse incompatible creative overrides. Compute mood from the effective kit's open locks. Pin the experience together with story creation. Do not force a different voice or change prepared prose to make a test pass.
3. Prove same-key retries, historical resumes, legacy starts, private visibility, personal requests, template consistency and two independent titles in one world. Pass E,D. Send E1 the exact safe permission projection and E2 the edition resolver.

### E1 — edition entrance

Own `Edition/page.tsx`, `EditionForm.tsx`, `terms.ts`, `to-edition.ts`, `edition.module.css` and `tests/edition-terms.test.ts` as needed. Read `lib/edition.ts` and the actual input forwarded by `Reader.tsx`.

1. Render §3 based on D3's server projection. Do not rely on query flags. Suppress general customization on published books. Retain open, back, required validations, ownership, accessibility, permitted pronouns and Printed for. Keep requested story controls that produce supported terms. Remove or explain a nonfunctional length choice; do not change chapter count at runtime.
2. Ensure stale local unbegun data cannot reintroduce disallowed settings. Do not mutate begun progress, copies, user comfort, consent or begin keys. Supply E2 with exact allowed values and recovery path. Verify a chosen allowed preference actually appears in the begun edition. Pass E.

### A3 — candidate integration

Own `Candidate/page.tsx`, parent form composition and tightly scoped styles. Read `app/worlds/[worldId]/stories/stories-forms.tsx` and current cover/publish UI.

1. Wire authorized D2 data into A1 and A2. Keep cover preparation and experience save independent. No nested forms. Show summary in published state. Do not require an extra design step when inherited defaults are valid.
2. Send expected revision with save and publish; dirty or invalid drafts cannot silently publish earlier settings. Handle concurrent edits, preview failure, closed world, permission loss and network interruptions. Preserve unsaved values until deliberate reload. Verify cross-title isolation. Pass A,V.

### E2 — reader integration (lead)

Own `Read/page.tsx`, `first-kit.ts`, `actions.ts`, `Reader.tsx`, `Journal.tsx` and related assigned tests. Inspect `src/story/view.ts`, `src/story/interlude.ts`, `src/plates/index.ts`, `src/art/headpiece.ts`, `src/art/frontispiece.ts`. Assign any server-side suppression changes as a separately locked child.

1. Resolve exact title before begin and exact edition after begin, including copy/resume. A cookie is only a hint, never authorization. Validate world and title association. Avoid flashing another title's look; if identity is unresolved use a neutral shell until safe. Preserve device/cookie first paint. Do not leak preferences or drafts through caching.
2. Supply only permitted terms to `beginLiveStory`, respect replay and handle stale-form return. Apply P1 policy to W5, journal and ending, including `off` and no paid effects. Check every plate source and any scheduling path for off mode. Align first paint and hydrated mood as far as available with no wrong-kit swap. Preserve requests and samples.
3. Rerun J1 plus J2. Deliver actual clock, browser and DB evidence, including two titles in a world and a legacy edition. Hand off a clean R2 candidate.

## Art, performance and optional work

### G1 — select an eligible memory

Own a pure helper under `src/art/` and focused tests. Read `src/art/brief.ts`, `sanitize.ts`, `frontispiece.ts`, `src/story/view.ts` and §5. Use typed completed chapter data on the accepted path, not the client selector as authority. Require validated mode, selected nonfinal chapter, verified completion, committed reader choice and allowed style/rating. Select a safe place or object grounded in that chapter. Omit ambiguous or unsafe material. Reuse existing typed visual descriptions and sanitization, avoid copying manuscript text or identifying inputs to the provider. Return no job when requirements fail. Produce deterministic eligible and ineligible examples, fallback and alt. Pass G eligibility.

### G2 — deliver private art (must split)

Lead issues three sequential work orders with preassigned paths: **G2.1** persistence/authorization; **G2.2** queue and reservation; **G2.3** delivery and deletion. Read `src/plates/{pieces,draw,files}.ts`, `src/story/play.ts`, `Read/actions.ts`, existing worker dispatch, cost ledger and private read controls. Follow `database-changes`, `security-boundaries`, `llm-app-engineering` where applicable.

1. Define stable per-edition request identity, state, private storage key, current rights checks, failure disposition and cleanup. Unique admission across concurrent submissions. Do not reuse immutable public `app/story-art` or a world-shared art URL for branch-specific data.
2. Reuse existing authorized background work and budget mechanism. Failure to schedule art cannot undo or stall a choice. Never reserve on a speculative path. Respect explicit payer permission; author selection cannot authorize spending a reader's key. No duplicate effect after timeout, stale worker or retry. Treat unknown provider outcome as held for reconciliation, never blindly redrawn. Do not compete with chapter-critical capacity. Use fake draw with deterministic delayed results.
3. Serve through existing authorized private mechanism or a minimal protected endpoint with private cache behavior. Confirm authorization, accepted route, rating and deletion on delivery; purge assets when rights or retention require. Reuse current refresh or later read to learn readiness, no new polling loop. No leaking job IDs/paths or prompts to other readers. Pass G,D before G4.

### G3 — render a completed-chapter illustration

Own an isolated image component/style and rendering tests; no `Reader.tsx` or job edits. Use same frame, dimensions, caption and night behavior as plates. Handle ready at entry, late while examining another image, missing, decode failure and off. Never overwrite focused activity or shift prose. Include a noninteractive thumbnail for collection/Contents with no duplicate spoken caption. Use local fixtures only. Pass G,I rendering cases. Deliver integration props to G4.

### G4 — connect selected artwork (lead)

After G2 and R2 checks, sequence edits to A1/A3, D2, W4 and E2 paths. Enable selected mode only with all prerequisites present, show eligible chapters and approved cost/permission language. Recheck both save and enqueue. Wire the private result to interlude and later collection without blocking reading. Simulate delayed completion, failed draw, repeat choice and changed permissions. Pass J3. Keep actual external drawing disabled without separate approval.

### T1 / X1 — separate perceived wait from latency

T1 is read-only. Inspect `src/story/{reading-report,milestones,play}.ts`, `scripts/report-reading.ts`, current reader milestone calls, write/verification stages and AR D3/D5. Return the evidence table in T. Identify missing observations explicitly. X1 is a separate conditional work order: lead locks one proven bottleneck with the owning team and approves an experiment before editing. Prefer reuse of prepared work or avoiding redundant UI latency. No speculative increase in model calls, releasing unverified text, weakening final checks, or new production tracking by default. Pass T,W.

### X2 — chapter-ready notices (conditional)

Inspect `src/story/ready-notice.ts`, `ask.ts`, `app/books/Books.tsx` and existing unsubscribe controls. Preserve request-only consent. After approval split into consent/storage, idempotent delivery and UI. Offer one clear per-wait opt-in to an eligible verified account, withdrawal and status; no automatic subscription. Send only on real readiness, suppress if already resumed, stale, closed or revoked. No prose or secret links in messages. Pass N with fake outbox.

### R1 / R2 / R3 — independent review

Use the matching J scenario on the exact combined SHA. Reviewers are read-only. Attach artifacts and reproducible observations; return to the owning card for a bounded correction. The lead records cross-card findings, reruns affected contracts and decides release per Z. Never use a passing sample alone to prove live behavior.
