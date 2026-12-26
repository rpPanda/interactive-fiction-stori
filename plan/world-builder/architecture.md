# Integration contract and open engineering checks

Planning anchors at `54496f44`. Recheck routes, schemas and tests on the execution base. Proposed records below describe responsibilities, not a mandate for new tables or services. Keep the modular Next.js app, PostgreSQL, worker and existing adapters. Add the smallest compatible capability after proving the gap.

## Existing seams to inspect before changing

| Concern | Start here | Preserve |
|---|---|---|
| Builder access and navigation | `app/worlds/page.tsx`, `app/worlds/room.tsx`, `src/auth/access.ts` | Ownership, editing switch, role gates, legacy deep links |
| Book upload and jobs | `app/worlds/book-forms.tsx`, `app/worlds/new/`, `src/builder/job/` | Divisions, budgets, checkpoints, existing jobs |
| Verified world | `src/world/operations.ts`, `log.ts`, `edits.ts`, `reducer.ts`, `projection.ts`, `snapshot.ts` in that directory | Typed operations, transaction ordering, history, undo and version pins |
| Author evidence | `src/viewer/`, `app/worlds/[worldId]/story/`, `questions/`, `map/` | Passages, reported claims, presence chart, corrections |
| Story requests and controls | `src/world/controls.ts`, `src/story/author-story.ts`, `app/worlds/controls-form.tsx`, `app/worlds/[worldId]/stories/` | Eligibility, author review, intent versus enforcement |
| Reading and looks | `src/world/reader-world.ts`, `src/looks/`, `app/looks/`, `app/w/[world]/yours/` | Reader isolation, look pins, comfort and reset |
| Release and search | `src/world/ready.ts`, `src/publishing/`, `src/story/titles.ts`, `app/page.tsx`, `app/w/` | Rights, audience, addresses, visibility, sample consent and revocation |
| Provider work | `src/llm/budget.ts`, `app/settings/`, [BYOK](../byok.md) | Actual payer versus initiator, supported models, limits and no silent fallback |

## Boundaries to settle in phase 0

**One owner and identity.** Use current authenticated ownership. A workspace mutation carries a stable world identifier, active timeline, expected revision and operation identity. Derive actor and access server-side, including background jobs and downloads. Solo means no invitations, shared edit UI or realtime infrastructure. Retain attribution so a later permission model need not guess authorship.

**Working material versus approved truth.** Keep raw notes, revisions, unaccepted suggestions, transcripts and private attachments outside generation projections. A decision references an immutable source revision and span or an explicit creator statement. Accept via existing typed validation and append transaction, checking ownership, scope, idempotency and expected revision. Save the decision and operation together. Replaying a request returns the same result. Undo records a further change. A rebuild from accepted operations must agree with the serving projection.

**Original worlds.** Inventory all assumptions about a book, chapter, mention, source count and passage ID in creation, derivation, readiness, planner, title generation, visibility and public listing. Prove a creator-originated source record with authorship, revision, approved material and rights scope. Preserve the original private note separately. No fabricated passage, dummy upload, empty-source exemption or removal of the public rights check. If an existing entity requires textual evidence, define a typed author-origin alternative and test every consumer before widening eligibility.

**Time and versions.** Separate operation sequence, historical time, reveal order and reader progress. An author branch references a fixed parent snapshot plus a historical cut and its own changes. Verify whether current world-scoped operations permit a derived world with explicit lineage or require a branch key; choose one before migrations. Prove inherited references, cycle prevention, temporal filtering, replay, snapshot isolation and dependency-safe archival. Reuse the original timeline for legacy data without renumbering existing sequences. Include branch, revision, actor scope and viewpoint in derived caches.

**Context selection.** Start from approved data within the selected world and branch, then time and permission filters, then viewpoint knowledge. Only explicitly selected private excerpts can enter an authorised private task. Separate author and reader payloads before serialisation. No client-side concealment of secrets. Invalidate derived search results, job inputs, thumbnails and previews on permission changes. Cross-world preferences are typed values, never text retrieval across fictional worlds.

**Reader continuity.** At story start pin release revision, effective controls, look, allowed opening and reader continuation under existing rules. New editions may use later releases. Existing editions must not silently migrate. A simulation uses its own temporary state and cannot invoke live story publishing, reservation, reader-world updates or engagement tracking. Test the distinction even when author and reader accounts coincide.

**Job lifecycle.** Reuse durable job mechanics where applicable. Persist input revisions, task, owner, intended payer, consent, caps, checkpoint, cancellation status and safe diagnostics. Deduplicate dispatch, bound retries and reconcile interrupted jobs. Recheck access, freshness and spend before each external unit and before delivering results. No model credentials in queue payloads, logs or browser data. Coordinate retry and budget changes with AR owners.

**Assets and sources.** Validate formats before parsing, isolate untrusted document content, bound resources, and keep originals private. Store attribution, permitted uses, description, approval and revision for art. Serve only permitted renditions and prevent expired permission from being restored via caches or old links. Verify operator retention and deletion policy before ingesting real private material.

**Discovery.** At `9cbfde25`, `app/page.tsx` still obtains the whole eligible collection, then shows search results 30 titles and 12 worlds at a time, with shelf facts read in batches. P2 builds on that paging and moves filtering and paging into the data layer. The builder list requests thumbnails per world. Filter access and title eligibility before sorting, counting and paging in the data layer. Use a stable tie-breaker and bounded result projection. Batch visible thumbnails. Index measured filters after examining query plans. Recheck eligibility at read time even if search data is cached. Do not create a separate search service without measured need.

## Change and rollout discipline

1. Baseline old and new reads against isolated fixtures. Inventory overlapping AR work on job recovery, planner safety, budget and release paths; RX work on author controls, presets, previews, publication, pinning and illustrations. Use the accepted shared implementation. If missing, name its owner and block only dependent live integration.
2. One lead orders additive migrations, generated database types and compatibility readers. Review constraints, locking, data volumes, indexes and reversible backfills. Test empty and populated databases, interruption, restart and repeated migration. Do not modify old applied migrations.
3. Integrate behind existing access boundaries. Compare legacy and new outputs for unchanged worlds before redirecting routes. Preserve edit, review, history, appearance, access, addresses, source reading, reports and in-flight jobs. Test a live draft created by the new UI with the previous supported reader.
4. Rehearse reverting routing and stopping new jobs while retaining new data and author changes. Never send a new operation to an old reducer unable to interpret it. If older code cannot read new records, keep the compatible read layer and disable affected writes until repaired. Backups and recovery drills remain essential while creator export is deferred.
5. Remove old screens only after parity, rollback and owner review. Destructive cleanup, paid calls, provider onboarding, production migration and deployment need separate authority.
