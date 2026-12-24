# First beta pilot: owner's checklist (B1)

**What it is.** One batch of 5 invited readers each reads a prepared shelf story on https://ifstori.website, and the owner watches the first sessions. The pilot spends at most $5 on the site's keys and uses prepared stories only. Public sign-up stays as it is. This is not a launch.

**Accounts and stories.** The lead has made five reader accounts, Pilot Reader 1 to 5. Their addresses are made up and their passwords are random. They are stored in `~/.config/ifstori/pilot-accounts.txt` (mode 600) and never in the repository. Readers do not sign up, so this batch does not test sign-up. Password reset by email is enabled: the deployed Worker has the Cloudflare `EMAIL` binding and `MAIL_FROM` setting, and the owner confirmed delivery on 18 December 2026. The agent sent no test email. A reader who forgets their password can request a reset link from the sign-in page. The lead's quick read (a model's, not a human review) of the six prepared shelf stories found all six complete and readable. Suggested to feature: *The Order at the Bank*, *The Saturday Train*, *The Patroness's Initials*; the others (*The Hours Between*, *A Visit Prolonged*, *The Missing Relief Roll*) are weaker. The owner reads the featured ones first. The contact address for readers is `hello@ifstori.website`, an alias at the registrar meant to forward to the owner's inbox (set up by the owner; forwarding not yet tested).

## Before handing out the first login
- [x] Email password reset is enabled on the deployed site. `/sign-in/forgot-password` offers the reset form; `/sign-in/reset-password` without a token shows the invalid-or-expired-link state. The owner confirmed mail delivery works on 18 December 2026. The agent sent no email for this check.
- [x] The cloud recovery drill has been rerun: first read 212.816 s against the 5-minute target, counts matched (docs/DEPLOY.md, "Recovery drill (O2)", 17 December 2026).
- [ ] The owner has read the featured stories.
- [x] `https://ifstori.website/privacy` loads signed out and shows the current notice (checked 23 December 2026). Only GET and HEAD are public for that path.
- [ ] Operator deletion is rehearsed: `npx tsx scripts/delete-account.ts --email <address> --dry-run`, with `--confirm-host <exact host>` for the cloud database. It is not an npm script. The dry run rolls back, and no pilot account is deleted for this check.
- [ ] Weekly retention check: the Worker's Monday 07:00 UTC cleanup (`wrangler.jsonc`, `0 7 * * mon`) has completed on the deployed Worker, and the owner or lead has seen its `privacy retention` log line, which holds counts only.
- [ ] **Owner:** `hello@ifstori.website` forwards: send it one test mail from another address and see it arrive. No agent can check this.

## The $5
No code enforces it. Only the $20 monthly limit and the $2 per reader per day are automatic, and both stay as they are. Check it by hand after each session and daily until day 14:
`bash -c 'source scripts/cloud/env.sh && DATABASE_URL=$CLOUD_DATABASE_URL npm run report:cost -- --from <first login day> --to <tomorrow>'`
Read the line `Of which live (site set): $…` (the pilot's real spend; the `Payers` line also counts copied test rows), and add $0.20 for each unpriced story call the report names (none on 18 December). **At $4, stop handing out logins and starting stories.** This stop is manual: no code enforces it.
Each start also makes the site write a replacement title, which is extra cost. The shelf is the same for everyone, so readers may pick any listed title, not only the featured ones.

## The session
Say only: **"Find a story you'd like to read."** Then watch in silence until the reader makes the first choice. Do not explain, do not promise rewards, and do not prompt anyone to start a second story.
Note for each reader: device (at least 2 phones and 2 laptops across the group); whether they reached a story without help; time to the first page; the first thing that confused them; any waits.
Then ask:
1. "What changed because of your choice?"
2. "Where did you almost leave?"
3. "Who would you send this to?"
4. "Did anything about how the page looked get in your way?"

## A week later (the owner asks each reader, through a channel the owner already uses with them)
The owner has decided to ask these three questions, one week after each reader's first session. They are not emailed to the account address, which is made up. No reminder, no prompt to start a story, no reward. Record the answers as counts only.
1. Did you finish the story you started? If not, what made you stop?
2. Have you read another story since we spoke? If not, what would have made you want to?
3. Did anything go wrong, such as losing your place or a charge you did not expect?

## After
Count day 7 and day 14 from the last reader's first session. Run the reading report (read-only). It shows finishes, "would read another" answers, returns and waits:
`bash -c 'source scripts/cloud/env.sh && DATABASE_URL=$CLOUD_DATABASE_URL npm run report:reading -- --from <first login day> --to <day after last start> --as-of <today>'`
Then run the cost command above over the whole pilot. Both reports are read-only, and the reading report prints counts only, never identifiers or answers. The reading report does not exclude the owner, so your own test reading is counted (`docs/MANUAL-VERIFICATION.md:18`). Start `--from` after the owner's last test start. Never hard-code identities.
**Pilot bar (settled; supersedes the rule above and the B1 pilot-go line in `plan/roadmap/04-operations.md`):** 3 of 5 finish a story within 168 hours of the first observed start, and 2 of 5 start a different story within 168 hours after that finish. The reading report defines it (`src/story/reading-report.ts`):
- **Cohort:** each invited reader's first observed start, when it is short. The five readers make the denominator, 5, for both numbers. A reader whose first start is not short, or falls outside the report's window, is left out and counted in `excluded`. If that happens the denominator is not 5: the lead reports it and the owner decides how to count it.
- **Finish:** the `finished` milestone of that story, at or after its start and up to 168 hours after it. Numerator: the report's `finished.n`.
- **Second story:** a different story ID of the same reader, started strictly after that finish and up to 168 hours after it. A new edition of the same title counts, because each edition has its own story ID; resuming a story already begun does not. The owner confirms this reading.
- **Numerator for the second story:** the report's `returned.n`. Do not use its printed `of`: it counts only finishers at least 168 hours past their ending, not the five readers.
- **When to read it:** only when `pendingStarters` and `pendingReturns` are both 0.

**Stop at once** if there is any privacy, safety, duplicate-charge or lost-progress problem, or if spend reaches $4.

Not verified: what is on the live shelf now.

## Message to send with each login
> Hi <name>. I'm testing a story site I made and would like to watch you try it for about 15 minutes. Open https://ifstori.website/sign-in and sign in with the email `<email>` and password `<password>` (they are made up, only for this test). Then find a story you'd like to read. If anything goes wrong, write to hello@ifstori.website.
