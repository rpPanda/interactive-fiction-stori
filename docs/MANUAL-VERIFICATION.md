# Manual verification: the roadmap, part by part

For the owner. Click through what shipped and tick it off. Written 17 December 2026 against local `main` (docs-only changes since the live deploy); the live Worker is version `adc219a1` (docs/AUTH.md). Sources: `plan/roadmap/`, the phase handoff notes, docs/DEPLOY.md, AUTH.md, MEASUREMENT.md, BETA-PILOT.md and the code.

**Marks.** **COSTS**: the site calls a paid model. Starting a story costs about $0.013–0.023 for chapter one on the site's keys (the lead's figure; it is not in the docs), and each start also has the site write a replacement title (docs/BETA-PILOT.md). **LOCAL**: better on a local copy: `npm run db:up`, `npm run db:migrate`, then `env -u OPENAI_API_KEY -u ANTHROPIC_API_KEY npm run dev` and open http://localhost:3000. **PHONE**, **2ND PROFILE**: needs a phone, or a second browser profile or private window (signed out, or another account). **UNCONFIRMED**: the guide could not check it.

Commands that read the live database use `~/.config/ifstori/deploy.env` through `scripts/cloud/env.sh`. Never paste that file's contents anywhere.

## 1. Phase 0, Establish evidence

Shipped: private reading milestones in table `reading_milestone` (migration 0041) [M1]; the reader records page seen with its wait, choice, finish and feedback [M2]; a read-only cohort report `report:reading` [M3]; a read-only spend report `report:cost` [C1]; a GitHub Actions workflow `checks` [O1]. Deployed with Phase 0 on 16 December.

- [ ] Signed in, open **Your books** (https://ifstori.website/books), press **Continue** on a book you already have, and read on to a page you have not seen. Expected: the page shows as normal; nothing visible about measurement.
- [ ] Optional, **COSTS**: make one choice in that book. Expected: the next chapter appears (if it was not written ahead, there is a wait). Cheaper: skip; the report below still counts your earlier reading.
- [ ] In a terminal in the repository, run the reading report over Phase 0 so far:
  `bash -c 'source scripts/cloud/env.sh && DATABASE_URL=$CLOUD_DATABASE_URL npm run report:reading -- --from 2026-12-16 --to 2026-12-17 --as-of 2026-12-17'`
  The window runs from the first day up to, not including, `--to`; `--as-of` must be on or after `--to` and no later than today (UTC), so a window that includes today can only be reported tomorrow.
  Expected: counts and percentages only (starters, first page, choice, finish, feedback, wait median/p95 with sample counts), no names, emails or ids. Your own reading is included: the report does not exclude the owner.
- [ ] Run the spend report for the same window:
  `bash -c 'source scripts/cloud/env.sh && DATABASE_URL=$CLOUD_DATABASE_URL npm run report:cost -- --from 2026-12-16 --to 2026-12-18'`
  Expected: totals that reconcile to the ledger, unpriced calls shown as unknown, and a line `Of which live (site set): $…`, which is the real live spend.
- [ ] Open https://github.com/rpPanda/interactive-fiction-stori/actions. Expected: the `checks` workflow, with a green run on `main` (the latest recorded is run 50036621259 on 58922fc, which passed).
- [ ] **LOCAL**: `npm run --silent prune:milestones` against the local database. Expected: a target line on stderr and a number of rows removed. Do not run it on production until you mean to (docs/MEASUREMENT.md, it deletes).

Known gaps:
- Hidden-tab timing, a stalled network and reading on a second device were never run in a real browser for the milestones.
- A story begun without an account is not measured until sign-in moves it to the account (docs/MEASUREMENT.md).
- GitHub branch protection and the required `checks` status have not been confirmed.
- Whether the weekly production prune is being run is not recorded anywhere.

Not built: C2 (write-ahead cost experiment) needs your spend ceiling, wait tolerance and savings target; C1 found unused branches are about a tenth of spend.

## 2. Phase 1, Get to the ending

Shipped: the landing page offers one prepared chapter one [R1]; an **Aa** button for reading settings, a visible Continue with a Space hint on keyboard layouts [R2]; waits, Try again and resume keep your place [R3]; the ending with **Read next**, **Browse tonight's titles** and "Would you read another?" Yes / Maybe / No [R4].

- [ ] **2ND PROFILE** (signed out): open https://ifstori.website/. Expected: a **Read chapter one** button next to a title, and **Make an account** beside it.
- [ ] Press **Read chapter one**. Expected: the chapter's prose at `/t/<slug>/first` straight away, no sign-in, no wait; at the end "The next chapter is written as you choose, so it needs an account." with **Sign up to go on**, **Sign in** and **Back to the back cover**. Nothing is spent.
- [ ] **PHONE**: repeat the two steps above on a phone. Expected: the same, readable without zooming.
- [ ] Signed in, open a book from **Your books** (**Continue**). Press **Aa** at the top right. Expected: the journal opens at the type and light controls; **Smaller / Standard / Larger** and "Night: light ink on a dark page" work at once.
- [ ] Reload the page. Expected: your size and Night choice stay, with no flash of the other setting.
- [ ] On a laptop, press **Space** with nothing focused. Expected: the next passage appears; the Continue button shows a small "Space" label. **PHONE**: the "Space" label is not shown; tapping **Continue** works.
- [ ] Press **J**, then **Escape**. Expected: the journal opens, then closes, and focus returns to the button you came from.
- [ ] Signed in, open https://ifstori.website/samples (synthetic demonstration pages, no model calls), then "Reading: a chapter being set" and the sample's "A long wait" and "Next chapter unavailable" links. Expected: a quiet "being set" note, then "This chapter is taking longer than usual, but your place is kept…"; the unavailable state offers **Try again**. Nothing is spent.
- [ ] In `/samples`, open a title's **Reading page**. Expected: in chapter one, the cue "At the end of the chapter, you choose what happens next." (shown on samples only, not in live books).
- [ ] **PHONE** + laptop: open the same live book on both, go on one page on the laptop, then return to the phone and reload. Expected: the phone shows the laptop's place, no second copy of the book.
- [ ] The ending: open a finished book from **Your books** → **Finished** → **Read it again**, or finish one you are reading (**COSTS** for any chapter not yet written). Expected: the bound edition, then **Read next: <title>** for the next title in the same world, or another title from tonight's shelf if that world has none; **Browse tonight's titles** and **Your books, where this one now stands finished** are always present, alongside "Would you read another?" with **Yes**, **Maybe**, **No**. UNCONFIRMED: whether "Read it again" shows the question; a finished live book you own does.
- [ ] Press **Maybe**, then **Yes**. Expected: "Saving your answer…", then "Thank you for answering."; the second press corrects the first (the report counts one answer).
- [ ] Press **Read next: <title>**. Expected: that title's back cover; no story is started until you press **Open the book** (**COSTS**).

Known gaps:
- No screen-reader test of any of this; Space in Safari and Firefox untested; no physical-device runs by the agents.
- Focus after a refused or stale choice was fixed in code (85bb6cc) but not checked in a browser.
- The page for an unavailable edition: its title is restored (2c44ae5); whether it now has a heading is UNCONFIRMED.
- A successful writer retry and the five observed first-visit sessions for R1 have not been run.

## 3. Phase 2, Test distribution

Shipped: a shareable sample link with title, description and a 1200×630 cover image, and **Copy sample link** on the back cover [G1]; drafting a page kit is admitted against the site's limits, shows its cost first and has a daily run limit [A4].

- [ ] **2ND PROFILE** (signed out): open a back cover from the landing page (`/t/<slug>`). Expected: the back cover, **Read the first chapter**, **Sign up to open the book**, **Sign in**, **Copy sample link**.
- [ ] Press **Copy sample link** on a laptop. Expected: "Link copied."; pasting gives `https://ifstori.website/t/<slug>`. If the browser blocks the clipboard: "Select the link to copy it:" with the address.
- [ ] **PHONE**: press **Copy sample link**. Expected: the phone's share sheet; closing it is not an error.
- [ ] Open `https://ifstori.website/t/<slug>/cover.png` signed out. Expected: a 1200×630 image of the book's cover with its title (checked by the lead with a signed-out request on 17 December: 200, image/png).
- [ ] Optional: paste a sample link into a messaging app sent to yourself. Expected: a preview with the title and cover. Apps cache previews; an old one may persist.
- [ ] Signed in as owner, go to https://ifstori.website/worlds, pick a world, then its Ready page link **Draft kits from it, and shape every part of the page** (or go straight to `/looks/<world id>`). Expected, under "The feel you want": "Expected cost: … for <model>; never more than $0.60 per run. Up to 8 runs per author and 4 per world each UTC day." If the model cannot draft: "This model cannot draft within the $0.60 limit. Choose another model for planning in Settings." UNCONFIRMED: which model production names (gpt-6-luna would read "about half a cent").
- [ ] Optional, **COSTS** (up to $0.60, about half a cent on gpt-6-luna): **Draft three kits**. Expected: "Drafting. This takes under a minute…", then three kits. Cheaper: skip; the cost line above is the part A4 added.

Known gaps:
- No real messaging-app unfurl and no native share on devices checked by the agents; long-title and no-art covers not seen.
- The social-image font is still your open decision (it uses the bundled sans).
- The daily run limit cannot be seen by you: the superadmin is exempt from the count (only from the count; the site reservation still applies).

Not built: G2 (signed-out reading of a whole edition) and G3 (share at the ending) need the B1 pilot's go and your audience approval.

## 4. Phase 3, Invest on evidence

Shipped (in the live build, merged before the O3 deploy; the exact deployed commit is not recorded): the kit floor: licences recorded for all 42 font families (all OFL-1.1, licence text beside the files), identical font files merged, a `retired` flag, and a page that must be lighter than its ink by day [A1]; the reader's comfort at the bounds: below 640 px the running head, journal head and capital headings wrap, chapter numbers stay whole, plus stress-kit tests [A2]. The five house kits [A3] are decided, not built.

- [ ] Open https://ifstori.website/fonts/literata/OFL.txt. Expected: the SIL Open Font License text (checked by the lead: 200, text/plain).
- [ ] In the kit editor (`/looks/<world id>`, as in part 3), set the day page (ground) colour to a dark one such as `#111111`. Do not save. Expected: "Not readable enough to save yet" with "By day, the page must be lighter than its ink."; **Save the kit** cannot pass it. Then **Discard the changes**.
- [ ] Retired faces: none is retired today (every family has `retired: false`), so all faces should be offered. Expected: nothing to see; the flag is ready for later.
- [ ] **PHONE** (or a laptop window narrowed to 320 px, or 200% zoom): open a book from **Your books**, set **Larger**, turn Night on. Expected: no sideways scrolling; the running head and chapter heading wrap; chapter numbers are not split.
- [ ] Optional: in Chrome DevTools, Rendering → "Emulate CSS media feature prefers-reduced-motion: reduce". Expected: passages fade in rather than move.

Known gaps:
- Forced colours (Windows high contrast) were not fixed: only the journal's chapter marks have a rule; paper texture and ornaments are untested there.
- A2's checks were emulated in a desktop browser, not on devices or with a screen reader.
- The house kits' open points (true bold for Archivo and Cinzel, Cardo on a real phone, Field notes' marks) wait for A3.

Not built: A3 (house kits) waits for the B1 go; A5 (simpler editor) needs evidence from the G5 author pilot; A6 (does a kit help reading) needs B1 and G5; G4, G5, G6 need the pilot and G3; B2 (pricing) needs B1's costs.

## 5. Operations and beta gate

Shipped: self-service password reset by email, live since 17 December and verified once by you [O3]; the O2 recovery drill record in docs/DEPLOY.md, "Recovery drill (O2)"; the pilot checklist docs/BETA-PILOT.md and five pilot accounts, Pilot Reader 1–5, in `~/.config/ifstori/pilot-accounts.txt` (read it yourself) [B1 prep].

- [ ] **2ND PROFILE** (signed out): open https://ifstori.website/sign-in. Expected: a **Forgot password?** link. Press it. Expected: `/sign-in/forgot-password` with an Email field and **Send reset link**.
- [ ] Optional (sends a real email; already done once on 17 December): enter your address and send. Expected: "If there's an account for that address, we'll send a reset link." and a mail from `no-reply@ifstori.website` whose link lasts one hour. Cheaper: skip.
- [ ] Read docs/DEPLOY.md, "Cloud drill record — 17 December 2026" and "Cloud rerun". Expected: outcome "pass with gaps"; the rerun's first read at 212.816 s, inside the 5-minute target; counts matched. docs/BETA-PILOT.md has that box ticked.
- [ ] **2ND PROFILE**: sign in as Pilot Reader 1 with the details from the file. Expected: signed in; **Your books** is empty. Do not open a book: it costs, and it would start that reader's record before the pilot. Sign out. Repeat for 2–5 if you wish.
- [ ] Run the cost check from docs/BETA-PILOT.md ("The $5"):
  `bash -c 'source scripts/cloud/env.sh && DATABASE_URL=$CLOUD_DATABASE_URL npm run report:cost -- --from <first login day> --to <tomorrow>'`
  Expected: read `Of which live (site set): $…`; add $0.20 for each unpriced story call the report names (none in the window on 18 December). At $4, stop handing out logins.
- [ ] Optional, month to date: the SQL query in docs/DEPLOY.md, "Checking the month's spend". Expected: below the $20 `STORY_MONTHLY_USD`.
- [ ] Signed in as the superadmin, open https://ifstori.website/admin/spend. Expected: the month's figures show, and "No price recorded" reads 0.
- [ ] Contact address: send a test mail to hello@ifstori.website from another address. Expected: it arrives in ruddhipanda99+ifstori@gmail.com. The alias is set at the registrar (Namecheap) by you; nobody has tested it yet, and Cloudflare Email Routing is not used (the registrar's forwarding records are in the DNS).

Known gaps:
- Reset: no screen-reader test, the "too many tries" screen not seen, delivery only tested to your own provider. Pilot readers' addresses are made up, so they cannot reset; they ask you.
- O2: R2 restore, traffic switch, an independent snapshot and returning to the original target are untested; full sign-off is open.
- BETA-PILOT's other boxes are open: you reading the featured stories, and the `hello@` test mail.

Built, not deployed, not verified live: O4, "Email me once when this is ready" (migration 0043). It sends real mail, so only you can verify it; it needs the Cloudflare `EMAIL` binding and `MAIL_FROM`, as password reset does. The B1 pilot itself is yours to run. After the deploy (docs/DEPLOY.md, migrate first):

- [ ] **Verify your address.** Signed in as yourself, open `/account`. Expected: an "Email verification" section with **Send verification link**. Press it. Expected: "Check your inbox for a verification link." and a mail from `no-reply@ifstori.website` ("Verify your ifstori email") with a link to `/email/verify?user=…&token=…`. Open it and press **Verify email address**. Expected: back on Account, "Your email address is verified." Open the same link again. Expected: "invalid or has expired" on Account. (Pressing **Send verification link** a fourth time within ten minutes says to wait; the limit is three.)
- [ ] **Ready mail, COSTS.** On a world page, tick "Email me once when this is ready" above "Ask for a story" and ask for one (a start on the site's keys, about $0.013–0.023). Expected: `/books` shows it under Being planned with "We'll email you when it is ready." and **Cancel ready email**. Close the browser. Expected within a few minutes: one mail, "A story is ready for you", neutral text and a link. The link opens sign-in and, once signed in, `/books`, where the title is under Ready for you with "A ready email was sent." Wait longer: no second mail for the same request.
- [ ] **Cancel.** Ask once more with the box ticked and press **Cancel ready email** at once. Expected: "Ready email cancelled." and no mail when the story is ready.
- [ ] **Not offered when it should not be.** Signed out: no checkbox. Signed in with an unverified address: no checkbox, a link to Account instead. Sign-up is unchanged and asks for no verification.
- Not tested for you: delivery to a real inbox, spam placement and the 10 s send limit on Cloudflare. A send that times out is recorded as failed and not retried, so a mail arriving after "could not be sent" is possible.

Rolling back: the previous Worker ignores the new columns; a reader who ticked the box simply gets no mail. Nothing in the database needs undoing.

## If something is wrong

Tell the lead in the chat with the part number and step (for example "Part 2, the Aa step") and what you saw. A screenshot helps; never include passwords or the contents of `~/.config/ifstori/`.

To roll back the site's code (docs/DEPLOY.md, "Rolling back"): `npx wrangler deployments list`, then `npx wrangler rollback 5fb70644-74d3-471e-a8c7-249ca92a0d69` (version 40, from before password reset; live now is `adc219a1-251e-45eb-a8fa-54ab813e46be`). The database is not rolled back. Rolling back removes **Forgot password?**; read the rollback note in docs/AUTH.md (O3 checklist) first.
