# Measuring reading

What ifstori records about how a reader reads, why, for how long, and how to delete it. Tell beta participants this before collection is turned on. If the operator cannot run the weekly deletion below, keep measurement on a local database only.

## What is recorded

One row per observation in `reading_milestone` (migration 0041), for a signed-in reader's own live edition only. An edition begun without an account is not recorded. If that reader then signs in, the edition moves to the account with their keys (`moveReaderKeys` changes `story.reader_id`), and from then on its chapters, finish and answer are recorded; nothing is written for the time before.

| Kind | Meaning |
|---|---|
| `started` | The edition was begun. |
| `page_seen` | A chapter's first prose was shown, with the wait in milliseconds when it was measured. |
| `chosen` | A choice was accepted at the end of a chapter. |
| `finished` | The reader reached the end of the book. |
| `feedback` | The reader's yes, maybe or no to "Would you read another?" |

Each row carries the story it belongs to, the chapter, and the time it was recorded (a `started` row carries the time the story was begun). It holds no prose, choices, names, email addresses, URLs or provider details. The reader is found through the story, never copied into the row. The reader's browser sends `page_seen` and `finished` to `POST /api/reading-milestone`, which checks that the story is the signed-in reader's own (and, for `finished` and `feedback`, that the book's final chapter is written); the same endpoint accepts `feedback` for the ending question (the reader screen for it is a later card, R4). `started` and `chosen` are recorded by the server and cannot be sent from a browser. A `started` row is not recreated for a book begun more than 90 days ago.

## Why

To learn whether a reader finishes a short story and starts another, and how long they wait for a page. Nothing is sold, shared, shown to other readers or used to decide who may read.

## How long

Milestones and model-call request, output and parsed text have a strict 90-day cutoff. A milestone older than the cutoff is
deleted; a model-call row older than the cutoff is retained with `request` set to `{}` and `raw_output` and `parsed` cleared.
Its exact `cost_usd` and accounting fields remain unchanged. Re-merging old prompts and replaying saved steps will no longer
work after their text is scrubbed; reuse paths stop with `text removed by retention; re-running costs money` rather than silently
paying to recreate the missing result.

The cleanup should run weekly, so eligible rows may remain for up to seven days after the 90-day cutoff. That Worker schedule
is not installed by this card; until it is deployed, this weekly timing is not live. The existing milestone-only operator
command is:

```sh
bash -c 'source scripts/cloud/env.sh && DATABASE_URL="${CLOUD_DATABASE_URL:?CLOUD_DATABASE_URL is not set}" npm run --silent prune:milestones -- --confirm-host <host of CLOUD_DATABASE_URL>'
```

With `DATABASE_URL` unset, `npm run --silent prune:milestones` works on the local default database and needs no flag. A `DATABASE_URL` that is set, even one on this machine (a tunnel to the cloud, say), and any other target, need `--confirm-host` naming its host exactly. The tool prints its target (host, port and database, never credentials) to stderr and only the count to stdout. Deleting a story deletes its milestones (`on delete cascade`). Pruning cannot be undone, and a reader's earlier starts that were pruned no longer count: a report window that begins before the 90-day cutoff says so.

## Reports

All reports are read-only (each runs inside one read-only transaction), print aggregates only (counts, percentages, medians, timings and spend) and never identifiers, and run on the local database by default. For production, set `DATABASE_URL` as in the prune command above.

- `npm run report:reading -- --from <day> --to <day after> --as-of <day>`: the first-book funnel and the north star (first-observed short starters who finish and then start another edition within seven days).
- `npm run report:style -- --from <day> --to <day after> --as-of <day>`: the page comparison (A6). For each world, the kit its log held at each edition's pin: starts, first choices within a week, finishes and the median page wait. Within a world, a kit whose stop rate (no choice within a week, among starts a week old) is at least twice the rate of the kit before it, with 20 such starts on each side and at least 3 stops of its own, is flagged for the house to review; below 20 starts it makes no comparison. Every count prints, as in `report:reading`: a kit with one start shows that one edition's outcome and wait, so the report is for the house, not for sharing. The window is the one you pass: it does not build the card's matched 14-day windows, so run it twice around a kit change to match them. The comparison is confounded (world, book and plot differ between kits), so it can show harm but not help. Kits are named only by their saved source: one of the five house kits, `draft`, `by hand`, `mixed` or `by the author` (a model draft's own name and any other text are not printed). Built before any beta data exists: until B1 and G5 have run, its output is not evidence.
- `npm run report:cost -- --from <day> --to <day after>`: the model-call ledger for the window, reconciled to the ledger, with reader-observed and engine-only runs reported separately.
- Organic visits to sample stories (G4, when `PUBLIC_DISCOVERY` is on) are not recorded here and no tracking is added. Read them in Google Search Console: the performance report, filtered to pages under `/t/`, for the period since the listing went on. Aggregate search data is the only source; say so when it is unavailable.
