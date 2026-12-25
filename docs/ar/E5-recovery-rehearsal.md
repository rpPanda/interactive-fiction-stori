# AR-E5 — Local recovery rehearsal

Run by the lead on 2026-12-25, commit `5cec3ad2`, following `E3-recovery-protocol.md`, with synthetic data in two throwaway databases on the local `ar-pg` container (port 54511) and a local folder standing in for media storage. No provider key, email, cloud service or shared database was used. Host processes ran under `sandbox-exec`; outbound network and the Docker socket both failed with `EPERM`. Network egress from inside the database container was **not** blocked.

This proves application and database behaviour on one machine. It is not evidence about Neon point-in-time restore, R2, queues, routing or recovery time (E6).

## Results

| Check | Result |
|---|---|
| Migrations on an empty database | up to `0048_ask_recovery` |
| Gates G0, G1, G2 | clean; 53 tables in the dump |
| Counts, source at restore point vs restored | equal: 46 migrations, 1 world, 2 stories, 2 complete chapters, 1 reader key, 2 library entries, 4 users, 1 model call, 1 build job |
| Reconciliation rows R1–R14 | one expected difference (R12, the key written after the restore point) |
| Data lost | one library entry, `eoo:place:drill-after-snapshot`, written after the restore point |
| Pinned story | pin at world version 3, world at 4; pin unchanged after restore |
| Saved reader key | decrypts with the drill key; unreadable with another key |
| Picture lost after the restore point | restored copy identical; `200` with a matching hash, `404` once removed |
| Retention on the restored copy | 1 old model call scrubbed, 1 old milestone pruned |
| Withdrawn edition | hidden from another reader, still visible to its owner; visible again only if `removed_at` is cleared |
| Duplicate build delivery under a live lease | no change to the job or the call count |
| One choice on the restored story, stubbed | reached chapter 2 with no model call |
| Browser, 1280×800, signed-in owner | edition shown; no console errors or failed requests |
| Browser, another signed-in reader | not-found page |

Time from dump to verified restore was a few seconds on a tiny data set. It says nothing about the recovery time target.

## Corrections made to the protocol

1. The sandbox must allow local socket files under `/private/var/folders`, or `tsx` cannot start.
2. PostgreSQL 18 writes the `COMMENT - EXTENSION vector` line with a trailing space, so the pattern now allows it.
3. The "later world edit" set the look the world already had, so no edit was recorded. It now sets a different look.
4. The expected commit and last migration in steps I1 and 2 describe the base the protocol was written on.

## Found along the way

- A taken-down story tells its owner "Its world is private, so this stays yours", even when the world is public (`app/e/[id]/page.tsx` passes `worldOpen={open && !downBy}`). This predates the plan and is logged as a follow-up.
- The development server cannot fetch web fonts inside the sandbox; pages fall back to local fonts.

## Not covered

Chapter and candidate replays, a real queue, the stale-writer fence, a page rendered with a missing picture, and every cloud-only item in the protocol's section 8.
