# First beta pilot: owner's checklist (B1)

**What it is.** One batch of 5 invited readers each reads a prepared shelf story on https://ifstori.website, and the owner watches the first sessions. The pilot spends at most $5 on the site's keys and uses prepared stories only. Public sign-up stays as it is. This is not a launch.

**Accounts and stories.** The lead has made five reader accounts, Pilot Reader 1 to 5. Their addresses are made up and their passwords are random. They are stored in `~/.config/ifstori/pilot-accounts.txt` (mode 600) and never in the repository. Readers do not sign up, so this batch does not test sign-up. They have no password reset either: a reader who forgets their password asks the owner. The lead's quick read (a model's, not a human review) of the six prepared shelf stories found all six complete and readable. Suggested to feature: *The Order at the Bank*, *The Saturday Train*, *The Patroness's Initials*; the others (*The Hours Between*, *A Visit Prolonged*, *The Missing Relief Roll*) are weaker. The owner reads the featured ones first. The contact address for readers is `hello@ifstori.website`, an alias at the registrar that forwards to the owner's inbox (set up by the owner; forwarding not yet tested).

## Before handing out the first login
- [x] Password reset is live, and the owner's test mail arrived and worked (2026-12-17).
- [x] The cloud recovery drill has been rerun: first read 212.816 s against the 5-minute target, counts matched (docs/DEPLOY.md, "Recovery drill (O2)", 17 December 2026).
- [ ] The owner has read the featured stories.
- [ ] `hello@ifstori.website` forwards: send it one test mail from another address and see it arrive.

## The $5
No code enforces it. Only the $20 monthly limit and the $2 per reader per day are automatic. Check it by hand after each session and daily until day 14:
`bash -c 'source scripts/cloud/env.sh && DATABASE_URL=$CLOUD_DATABASE_URL npm run report:cost -- --from <first login day> --to <tomorrow>'`
Read the line `Of which live (site set): $…` (the pilot's real spend; the `Payers` line also counts copied test rows), and add $0.20 for each unpriced story call the report names (none on 18 December). **At $4, stop handing out logins and starting stories.**
Each start also makes the site write a replacement title, which is extra cost. The shelf is the same for everyone, so readers may pick any listed title, not only the featured ones.

## The session
Say only: **"Find a story you'd like to read."** Then watch in silence until the reader makes the first choice. Do not explain, do not promise rewards, and do not prompt anyone to start a second story.
Note for each reader: device (at least 2 phones and 2 laptops across the group); whether they reached a story without help; time to the first page; the first thing that confused them; any waits.
Then ask:
1. "What changed because of your choice?"
2. "Where did you almost leave?"
3. "Who would you send this to?"
4. "Did anything about how the page looked get in your way?"

## After
Count day 7 and day 14 from the last reader's first session. Run the reading report (read-only). It shows finishes, "would read another" answers, returns and waits:
`bash -c 'source scripts/cloud/env.sh && DATABASE_URL=$CLOUD_DATABASE_URL npm run report:reading -- --from <first login day> --to <day after last start> --as-of <today>'`
Then run the cost command above over the whole pilot.
**Pass rule for 5 readers:** 4 of 5 reach a story without help, and none of the problems in "Stop at once" below. Finishing and "would read another" need a second batch, for 10 readers in all. *This is the lead's reading; the owner to confirm.*
**Stop at once** if there is any privacy, safety, duplicate-charge or lost-progress problem, or if spend reaches $4.

Not verified: what is on the live shelf now.

## Message to send with each login
> Hi <name>. I'm testing a story site I made and would like to watch you try it for about 15 minutes. Open https://ifstori.website/sign-in and sign in with the email `<email>` and password `<password>` (they are made up, only for this test). Then find a story you'd like to read. If anything goes wrong, write to hello@ifstori.website.
