# 03 · A reader sends a book to a friend

[Board and execution rules](README.md) · First test **“This was my story. What would you have done?”** The recipient should get value even if they never register. Keep two links distinct: *sample this title* and *read my edition*. A free read means no new model call, not zero infrastructure cost.

## G1

**Haiku · Make the existing public sample look like a book when shared.** Own metadata for `app/t/[slug]/page.tsx`, `app/t/[slug]/first/page.tsx`, a single cover-image route and the narrow proxy exception it needs. Read the installed Next metadata/image guides, `src/story/{prepared,card,front}.ts`, `lib/titles.ts`, `components/Cover.tsx`, `proxy.ts` and `tests/auth-gate.test.ts`.

1. Confirm the canonical HTTPS origin from existing trusted configuration; do not derive absolute URLs from request host headers. For globally readable titles with safe prepared chapter one, set the actual title, a short approved world line and absolute Open Graph/Twitter URLs. Link the sample to its own page. For owner-only, unlisted, removed, unready, missing or unauthorised titles, return generic metadata and no identifying image. An authenticated viewer must not influence public metadata.
2. Use the existing approved cover language on a 1200×630 social image: book at its existing ratio, title and world readable at thumbnail size, small ifstori wordmark. Type-only fallback for missing/unapproved art. Use supported local assets only. No invented edition number, printed-for name, prose, choice, ending, remote image fetch or generated artwork. If Worker image rendering fails, ship a static branded fallback and report it.
3. Prefer a single exact GET/HEAD image path. Keep DB access out of `proxy.ts`. Check public eligibility again in the image handler and return indistinguishable failures. Use no-store for revocable content; verify a formerly public title no longer returns a personalised image after removal. Existing private responses must not be cached as public.
4. Add **Copy sample link** to the eligible back cover, with native share on supported devices, explicit copy fallback and a selectable URL if permission fails. Cancellation is not an error. No share prompt on page load.

**Done:** signed-out HTTP inspection of page head, absolute image URL, image content type and dimensions; long-title and no-art examples; negative tests for private world and revoked title; anonymous POST still denied. Run `preview-pages`, `auth-gate`, `landing-gate`, plus Worker packaging. Test a real messaging-app unfurl only with an approved public sample; note external caches can retain past previews.

## G2

**Luna · Let an owner explicitly offer a finished edition to signed-out readers.** This changes the audience. Require the operator's approval of the following policy **before coding**. If declined, use G1 sample links only. Own `src/auth/access.ts`, `src/publishing/{visibility,stories}.ts`, `app/e/`, `proxy.ts`, one migration and generated types. Review `src/story/edition.ts`, `src/publishing/rights.ts`, the report/takedown paths and all callers of `readableStory`.

**Proposed policy:** existing visibility continues to mean exactly what it meant before. Add a separate owner-controlled web-read permission, false for every existing and new edition. Eligible only for a **finished, public edition in a public, ready, rights-confirmed world approved for everyone**. No anonymous access to unlisted links, sensitive ratings, unfinished works or private worlds. Keep edition pages out of search for the pilot. A signed-in reader's existing authorised view remains available.

1. Write the denial matrix first. Enforce permission server-side in an owner-only action using `authorizeStoryOwner`, rechecking publication, rating, completion and moderation under the existing publication locking rules. Ask plainly: “Anyone with this link can read the whole book, including your choices.” Show a preview of exactly what leaves the account. Never set visibility or this permission on copy/share.
2. Store the opt-in on the story. Clear it on edition visibility downgrade or removal. On world withdrawal, takedown, eligibility loss or rights change, deny immediately and require fresh consent before reopening. Trace every withdrawal path. If reliable invalidation is not possible with the existing operations, stop and present the missing transition; never silently reactivate old links.
3. Allow GET/HEAD only on the exact `/e/<publicId>` shape in the proxy. Do not expose `/s`, `/w`, action endpoints or a wildcard subtree. Keep the proxy free of DB/auth-server imports. In the page resolve full session, then use a dedicated anonymous decision using the public address only. Never treat a signed cookie alone as ownership. Reject internal UUIDs, malformed, private, unlisted, removed and unknown addresses alike for guests.
4. Render only the approved title, world, published text of the chosen path and a route to an eligible public sample or home. No unpublished branches, private art tokens, printed-for data, email, raw IDs, share keys, owner controls or hidden client props. Inspect actual prose for embedded personalisation in the consent preview; exclude editions that cannot safely be offered. Keep **Sign in to report** with a safe return. No calls to begin, refill or write. Set noindex and no-store on guest editions; generic metadata until G3.
5. Test revocation after a successful read, old links, making public again, world taken down and restored, admin/owner access, logged-out bot, anonymous write, expired session and missing address. Inspect HTML, RSC payload, metadata and image endpoints, not only visible text. Confirm existing unlisted and signed-in behaviour by regression tests.

**Done:** `auth-gate`, `auth-access`, `story-publishing`, `publishing-worlds`, `auth-safe-next` and the new denial matrix pass; Worker build and a separate reviewer verify revocation. **Emergency rollback:** close the new anonymous proxy path first, then revert guest rendering. Previously copied content cannot be recalled.

## G3

**Haiku · Close the loop at the ending.** Own the finished-reader CTA, `app/e/forms.tsx`, `app/e/[id]/page.tsx` and shared presentation from G1. Reuse G2 decisions; no new access logic or model calls.

1. After the ending, place **Share this edition** beneath the next-read action. Open the owner's existing edition controls through the current owner path. Display accurate audience text: only me, signed-in link readers, signed-in public audience, or approved web readers. Never claim “anyone” unless G2 grants it. Offer **Share a sample instead** for eligible source titles.
2. For an opted-in edition use a generic branded image and approved public title only. No printed name, quote, ending, internal ID or recipient tracking parameter. Use `public_id` in the link. Suggested share text: “I finished [title]. What would you have done?” Use the G1 native/copy pattern; never label a sheet opening as a delivered share.
3. For recipients: put the book first. At its end show **Read a first chapter in [world]** if a safe public sample exists, otherwise **Explore ifstori**. Do not promise the same plot unless the exact premise is demonstrably available. Retain the report path. No sign-up interstitial before the shared text.
4. Run a consented paired pilot with up to ten finishers. PM manually tallies offers, voluntary shares, confirmed distinct friends opening, friends reaching prose, starting their own edition and finishing. Ask which part of the invitation mattered. Use participant-reported counts, not referrer guesses, link clicks or crawler hits. Do not build a public tracking endpoint.

**Done:** two separate browser profiles complete sender → guest read → sample → account → own edition. Repeat after revocation, with share cancelled and clipboard blocked. Run G2 suites plus `preview-pages`. Report `friends reaching prose / voluntary senders` and `friends starting / friends reaching prose` with counts. If fewer than three independent pairs reach prose, inspect the handoff before G4 or incentives. This is a pilot decision rule, not statistical proof.

## G4

**PM selects, Haiku implements · Curated discovery.** Proceed after three successful G3 pairs and explicit public-indexing approval. Own `app/robots.ts`, `app/sitemap.ts`, exact proxy exceptions and the existing landing shelf area. No new CMS.

1. Select up to three stable, owner-approved public-domain sample titles. Include only canonical, anonymous, safe, currently accessible URLs. Omit transient titles if availability cannot be guaranteed; index the landing page alone in that case.
2. Label a small editorial grouping **Start with these stories** using existing covers and genre/world lines. Only show it when it helps visitors choose; do not duplicate tonight's shelf. No fabricated popularity or reader counts.
3. Generate the sitemap from the same eligibility rules, never by enumerating all stories. Exclude `/e`, `/s`, gated worlds, accounts, reader routes, settings and query strings. Robots directives do not provide access control. Verify removal from the sitemap on withdrawal and safe handling by old links.

**Done:** anonymous fetch of every listed URL returns useful prose or an eligible back cover without a sign-in redirect. Check crawler responses and `auth-gate`. PM reviews organic sample visits using available aggregate search reporting after four weeks; report unavailable data honestly. No mass-generated SEO pages.

## G5

**PM + Luna · Expand supply one world at a time.** Start only when beta readers cite repetition or ask for another setting. Use existing author workflows, `docs/journeys/author.md`, `src/corpus/upload.ts`, `src/publishing/rights.ts`, `src/world/ready.ts` and `app/worlds/`. This is a pilot, not a marketplace build.

1. PM selects one contrasting work with documented distribution rights in target territories and a capped ingestion budget. Record source edition, translation, illustrations, permission, intended rating and who can withdraw it. Do not treat uploader attestation alone as independent rights review.
2. In a private staging world exercise upload → build → review names, relationships and contradictions against passages → approve material → choose look, cover and rating → ready → prepare two different short premises. Run Q1 before public listing. Record manual interventions, time, spend and reasons for rejection.
3. Start this step only once [A4](05-author-style.md#a4) is merged. Invite one rights-holding author through the existing invitation flow for their own private manuscript. Observe whether they can correct a fact, prepare a story, understand visibility and withdraw without developer help. Then give one task, timed and unaided: "Give your world a page you are happy with, and make it the one readers get." Stop the clock at ten minutes. Record whether they finished, how they started (house kit once A3 has shipped, drafts, or by hand), and where they hesitated. Afterwards ask "Does the page feel like your book?". These answers feed [A5](05-author-style.md#a5) and [A6](05-author-style.md#a6). Capture friction by step. Do not grant admin or site keys by default.
4. Promote only with owner and author approval. Share a G1 sample link with the author's audience first. Compare first-choice and completion counts to the original worlds using matched windows. Withdraw if quality, rights or budget fails; preserve existing readers' authorised editions under current policies.

**Done:** one reproducible checklist and ranked blockers; no second ingestion until reviewed. For any follow-up code ticket include `invites`, `build-job`, `ready`, `publishing-worlds` and the affected author tests.

## G6

**PM · Test “What would you have done?” before building forks.** Invite five willing pairs who completed G3. With consent use two already-approved routes from the same opening. Show each reader only their own route until both finish. Ask each to describe the first divergence and whether they would invite someone without a reward.

- If at least three pairs want another comparison, commission a separate design for two-sided consent, spoiler timing, revocation, accessible text comparison and cost. Otherwise keep simple links.
- If the stronger request is private exploration, prototype **Another telling from here** on paper. A future implementation must preserve the original, pin its world and plan, isolate subsequent memory, charge only new work and forbid forking someone else's private story. No mutation of past choices.
- If the request is ownership rather than replay, test a printable private keepsake before EPUB, gifting or fulfilment. No automatic name exposure.

**Deliverable:** counts, objections, one selected bet or a stop decision. No production code, rewards, leaderboards or choice percentages.
