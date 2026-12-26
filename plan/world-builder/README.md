# ifstori world builder — delivery plan

26 December 2026 · Planning baseline `main` at `54496f44` · **Plan only. No work order accepted or release authorised.** Prefix dispatches with `WB-`. Recheck current code before execution; never reset to this revision.

**Promise:** someone with a sentence can create a private world worth returning to. Someone with a trilogy can recognise their work, correct its interpretation and let a reader change something meaningful within limits they understand. Both can keep building indefinitely without publishing or using AI.

The Notebook is home. The Interview is an optional companion. The Atlas shows the same world through geography, relationships, time and knowledge. The first proof is one consequential choice in a private scene. The long-term proof is that a second story can take a genuinely different path while keeping what the author promised.

## How to run this plan

**Start or resume:** [Live progress board](progress.md) · [Shared blackboard](blackboard.md). The progress board owns current status. The blackboard owns coordination, decisions and evidence. Use one lead across all worktrees. Run `node plan/world-builder/status.mjs` from the checkout holding those files for a read-only readiness and consistency check.

1. Start with [journeys](experience.md) and [design](design.md). Read the applicable feature contract below, [architecture](architecture.md), [work orders](cards.md) and [verification](verification.md). The decision table owns scope, cards own dependencies and write boundaries, verification owns acceptance. Stop the affected card on conflict.
2. The owner approves implementation separately. The lead records current baselines, names owners, checks external gates and assigns disjoint writes. No elapsed-time promotions. An accepted prerequisite unlocks work; a mock only unlocks work explicitly labelled as design or fixture work.
3. Keep [existing world research](../world-creator.md), [builder history](../world-builder-build.md), [story planning](../story-creator.md), [provider choices](../byok.md), [architecture review](../architecture-review/README.md) and [reader experience](../reader-experience/README.md) intact. The architecture review and reader experience plans are implemented on `main`: build on that code and its records (`docs/ar/`), and do not re-run their cards. A plan alone is never evidence that code has shipped. Preserve [existing owner gates](../roadmap-next/phase4-5.md) for any work they govern.
4. Use the acceptance record in verification.md per card and per integrated phase. Separate deterministic correctness, observed creative quality, local release readiness and production approval. Missing evidence stays blocked. A release can omit an independent unfinished capability only by explicitly narrowing its scope with the owner.

## Delivery map

| Phase | Creator outcome | Work that can run together | Exit |
|---|---|---|---|
| 0 · Protect what exists | Current books, uploads and editions have a reproducible baseline | Inventory, fixtures and design walkthrough after baseline | G0: contracts, resources, rollback and evidence agreed |
| 1 · First creative session | Start from one sentence, keep a fact, try a choice, return tomorrow | Manual editor, provider controls and preview fixture against agreed contracts | G1: full private loop plus a zero-call manual path |
| 2 · Develop a world | Connect ideas, import a work, ask a question, explore people and places | Notebook, Interview, file readers, reference maps, art library, branch model | G2: same accepted edit visible across views and preserved through reimport |
| 3 · Direct and test | Compare timelines, decide what readers can change, rehearse multiple stories | Rules, quality review, background tasks, story organisation, temporal views | G3: bounded simulations, protected truths and no reader or branch leakage |
| 4 · Publish and discover | Publish a first story with its world; find it among thousands | Catalogue queries, public presentation, aggregate insights, release transaction | G4: eligibility, privacy, scale and unlisting proven end to end |
| 5 · Replace safely | Existing creators can move without losing work | Rehearsal, independent scenario review, performance and parity checks | G5: signed evidence, rollback drill, separate launch authority |

These phases describe integrated outcomes. [The dispatch board](cards.md) allows earlier independent preparation across phase boundaries. Do not wait for the Atlas to test the first sentence.

## Owner decisions and traceability

Each proof ID points to a scenario in [verification](verification.md). The early choices of standalone creation, adaptive assistance and all three views apply throughout.

| Decision | Binding scope | Work | Proof |
|---|---|---|---|
| 01A | Freeform first, structure optional | N1,N2 | N |
| 02A | Editable preferences across worlds, fictional memory isolated | I1 | I |
| 03A | Optional capped background research | I2 | B |
| 04C | Uploaded reference maps, markers, linked places and layers only | A1 | A |
| 05A | Independent named author timelines from a fixed point | T1,T2 | T |
| 06A | Solo first; ownership and attribution support later collaborators | F1 | F |
| 07C | Creator export and restoration deferred; preserve internal recovery | L0,R1 | R |
| 08B | Public world requires at least one published story | P1 | P |
| 09A | Full visual development and approved illustration references | V1,V2 | V |
| 10A | Desktop studio, mobile capture, review, browse and edit | D1,N1,A2 | U |
| 11A | Organise, Collaborate, Invent; explicit acceptance | I1 | I |
| 12A | Five knowledge states with provenance and history | F1,N2 | N |
| 13A | Resolve contradictions by intent | N2,M2 | M |
| 14A | Experiment immediately; responsible publication gate | S1,P1 | S,P |
| 15A | Four author-selectable degrees of reader freedom | C1,C2 | C |
| 16C | Reader submissions and adoption deferred | C2,P3 | C,H |
| 17A | Source precedence, edition history and chronology separate | M2 | M |
| 18A | Qualitative, evidence-backed editorial assessment | Q1 | Q |
| 19A | Comprehensive private testing, costs before runs | S2 | S |
| 20A | Aggregate insights and voluntary feedback | P3 | H |
| 21A | Full plan, early vertical delivery | J1 | J |
| 22A | Paste, TXT, Markdown, DOCX, EPUB, text PDF, multiple files | M1,M2 | M |
| 23A | Curated public-domain catalogue, progressive expansion | M3 | L |
| 24A | Platform usage and optional creator keys | B1 | B |
| 25A | Automatic model selection and advanced controls | B1 | B |
| 26A | Complete manual creation and organisation | N1,N2,A2 | N,A |
| 27A | Collections, series and standalone titles | O1 | O |
| 28A | Editorial studio, world character in the material | D1,V2 | U,V |
| 29A | Automated and human acceptance | X0,R2 | J,R |
| 30A | Progressive replacement, proved parity before retirement | L0,R1,R2 | R |

## Feature contracts

- [Notebook](notebook.md): capture, organisation, provenance, search and intentional ambiguity.
- [Interview](interview.md): creative authority, preference memory, context, jobs and cost.
- [Atlas and visual development](atlas.md): maps, people, time, knowledge, branches and art.
- [Imports](imports.md): source selection, formats, passage review, editions and rights.
- [World quality](world-quality.md): editorial judgement and private rehearsals.
- [Reader control](reader-control.md): freedom, enforcement, starting points and story organisation.
- [Publishing](publishing.md): releases, discovery, scale and privacy-preserving insights.

## Limits and assumptions

No terrain painting, map generation, scanned-document OCR, live collaboration, creator export/restore, reader submissions, commercial pricing, new super-admin review tooling or rewrite of the prose engine. Existing safety, rights, moderation, accessibility and removal paths remain mandatory. No new public access by default. A creator can organise material manually; generated scenes, model-assisted extraction, images and simulations require separately permitted processing.

The plans below propose interaction copy, gate targets, screen arrangements and implementation boundaries. These are design recommendations, not observations of usage or shipped capabilities. Revisit an assumption with evidence if it fails a gate. Product owner owns creative acceptance; engineering lead owns integration and parity; operator owns provider terms, data policy, spending and release authority.
