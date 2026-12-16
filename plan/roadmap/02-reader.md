# 02 · The reading experience

[Board and execution rules](README.md) · Read `DESIGN.md`, `docs/journeys/reader.md` and the live components first. A new reader should see the writing before they have to configure anything. A returning reader should be one clear action away from their place.

## R1

**Haiku · One action from landing to prose.** Own `src/story/front.ts`, `components/Landing.tsx`, its styles and landing tests. Inspect `app/page.tsx`, `src/story/prepared.ts`, `app/t/[slug]/{page.tsx,first/page.tsx}`. No proxy change.

1. Capture current signed-out states with sign-in required: normal inventory, no titles, titles with no safe preview, sign-up closed. Keep existing cover links going to the back cover. Preserve the existing author link, labelled sample and signed-in shelf.
2. In `landingData`, in the existing nightly order, find the first of the displayed titles whose `previewOf` succeeds for a visitor with **no session, privileges or link keys**. Bound the lookup to the displayed set. Return only the safe slug and display title to the hero, never all chapter paragraphs or plan data. Do not use `lib/catalogue.ts` as inventory.
3. If present, primary link **Read chapter one** → `/t/<slug>/first`, with the title adjacent. Secondary **Make an account** when open, **Sign in** otherwise. If no preview, keep an appropriate account/sign-in action and omit the preview promise. No disabled dead button. Replace “about three chapters” with “Choose a short story, a longer read or a novel” or derive the actual count from the title. Do not change historical chapter counts.
4. At the end of a preview, verify the existing safe return to that title after sign-in, an honest back-cover path when registration is closed, and no promise to resume a personalised story that hasn't begun. If the existing route mishandles closed sign-up, fix only that CTA and `preview-pages` coverage. If inventory disappears mid-click, preserve indistinguishable missing/private responses.

**Accept:** first hero action displays prepared prose on mobile and desktop with zero story begins, generation jobs or reservations. The first unsafe candidate is skipped, no title leaks, all-empty renders. Run `landing-page`, `landing-gate`, `preview-pages`, `auth-gate`. In five observed fresh sessions record how many reach prose unaided, time to first paragraph and where others hesitate. Compare to the same task on baseline.

## R2

**Haiku · Make existing reading controls discoverable.** Own `app/t/[slug]/read/{Reader.tsx,Journal.tsx}` and adjacent styles. Inspect `lib/comfort-cookie.ts`, first paint and the existing journal open/close and keyboard handlers.

1. At 360px, 390px and desktop first identify the current progress, journal and Continue controls. Keep the chapter text as the dominant column. Add a compact labelled **Aa** button beside the journal, accessible name “Reading settings”. Open the existing journal at its type/lighting controls and focus the first control. Reuse the exact preference state, storage, kit and first-paint logic.
2. Keep a visible **Continue** button for touch and keyboard. Show the Space hint only on keyboard-capable layouts. One brief inline cue at the first relevant pause is enough: “At the end of the chapter, you choose what happens next.” No tour, forced gestures or full-page tap capture. Text selection, links and scrolling must stay native.
3. Constrain Space to the active reading surface: respect focused buttons, links, editable elements, selection, dialogs, modifiers, repeats and prevented events. Native activation must not advance two passages. At choices move focus logically to the choice group on explicit continuation, never on background polling. Escape closes the journal and restores the actual invoking control.
4. Inspect live announcements with a screen reader. Consolidate only if duplicated; announce wait → ready once without rereading the chapter. Audit ink, bands, focus, night and largest type against WCAG 2.2 AA: 4.5:1 normal text, 3:1 large text and required UI contrast. Aim for 44px touch areas; keep focus visible. Fix failing pairs locally, not via an app-wide palette change.

**Accept:** a new reader finds larger text without knowing J; refresh preserves light and size with no flash; 200% zoom leaves all actions reachable. Run `reading-first-paint`, `reading-kit`, `reading-whos-who`, `reading-part-end` and keyboard/browser checks. Do not claim full WCAG certification.

## R3

**Luna · Preserve place through waits, errors and a device switch.** Own the reader, `app/books/Books.tsx`, relevant reader styles and only the failing sync boundary if reproduced. Trace `readLiveStory`, `retryLiveChapter`, `lib/edition.ts`, `components/LibrarySync.tsx`, `lib/library-sync.ts`, `app/library/actions.ts` and `app/w/[world]/Another.tsx`. Existing polling and retry paths are the baseline.

1. Exercise the table below with local fixtures or controlled browser network failures. Record which states already work. Fix only reproduced gaps. Keep the last readable passage and committed choice visible when a request fails. Never overwrite a newer story, page or edition with a late response. Keep the existing idempotent begin key on retry.

| State | Reader sees and can do | Must not happen |
|---|---|---|
| Ready shelf title | Open directly; optional customisation remains secondary | Force a planning wait |
| Custom plan pending | Existing time estimate, “Find it in Your books”, return to shelf | Start another request on refresh |
| Chapter pending | Existing quiet placeholder, one status announcement | Fake progress or moving prose |
| Existing long-wait threshold reached | Plain status, leave for Your books if synced | Claim the chapter will finish unattended without evidence |
| Choice response lost | Reconcile latest server state before retrying | Submit a different choice on a stale screen |
| Transient write failure | Explain briefly; one Try again using existing retry | Duplicate work or reset the story |
| Budget paused | Explain pause using existing server reason and offer library | Busy retry loop or expose key details |
| Missing, removed or inaccessible | Neutral explanation and working library/shelf exit | Reveal private title, owner or removal reason |

2. Test account A choosing on phone, reopening on laptop, then returning to the stale phone. The last committed choice and chapter win. Test two editions of one slug including `?copy=`, sign-out then account B, offline then reconnect, and a local-only reader where supported. Do not merge identities by slug; respect current library ownership. Never promise cross-device saving to a local-only reader.
3. In Your books make the existing **Continue reading** path and chapter position obvious before secondary actions. Keep planning, ready and finished sections distinct. If no saved books, offer tonight's titles. Reuse existing links and labels for old editions. Keep library reads passive.

**Accept:** close while waiting, reload and continue without a second edition, lost choice or duplicate billable request. Exercise `library-client`, `library-sync`, `books`, `books-reading`, `story-budget-pause`, `reading-longer-books`, `auth-merge`. If resolving a conflict would require a new data-loss policy, stop with both competing states for review.

## R4

**Haiku · Make the ending satisfying and the second book easy.** Own `BoundEdition` in `Reader.tsx`, corresponding styles and the M1 feedback call site. Inspect current next-title selection in `src/story/titles.ts` and the finished-book paths in `app/books/Books.tsx`.

1. Preserve the ending, outcome, frontispiece and numbered cover. Do not interrupt the final paragraph. Preserve the current pause before recommendations; ensure keyboard and reduced-motion users can reach actions promptly without focus jumping. Do not auto-start a story.
2. Give one existing available same-world title first priority: **Read next: [title]** → its back cover. Never recommend the just-finished title as a new one. If none, **Browse tonight's titles**. Always retain **Your books**. Keep rereading and beginning another edition distinct. No generative recommendation call.
3. Below those actions ask “Would you read another?” with **Yes / Maybe / No**. Show for authenticated owners of live finished stories only. A single selection saves via M1; support correction with the same row. Show a quiet acknowledgment on success and an inline retry on error. Never disable the next link while saving. Keep feedback out of shared editions and samples.
4. Leave the existing edition share controls in place; G3 will link to them. Do not duplicate visibility settings or turn on publication.

**Accept:** with zero, one and multiple eligible titles, every end screen has a working next action. A next-link click alone does not register another start. Rereading a saved copy does not resubmit feedback. Run `story-titles`, `story-shelf`, `books`, milestone tests and repeat the M3 fixture after a correction.

## Browser matrix

Use existing local fixtures, not production reader data. An empty migrated database alone is not evidence for a populated shelf. If no safe fixture exists, name the missing state in the handoff. Read the repository's UI verification guidance after edits.

| Pass | Minimum evidence |
|---|---|
| Phone | 360×800 and 390×844, portrait, long title, largest type, light/night, last choice reachable with browser chrome. |
| Laptop | 1280×800, keyboard-only, 200% zoom, visible focus, reduced motion, no horizontal page scroll. |
| Access | Fresh signed-out context with sign-in required; signed-in reader; different reader; sign-up closed where relevant. |
| Recovery | Slow network, one dropped request, refresh, back/forward, empty inventory. No new uncaught console errors or unexpected failing requests. |
| Reading | First passage → Continue → first choice → next prose → ending → another title. Verify no premature selection, broken focus, lost place or surprise generation. |

Report route, state, observed result and any untested browser/device. A simulated viewport is not a physical device; static rendering is not a screen-reader test.
