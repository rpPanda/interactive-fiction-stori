# AR-D4 browser check

Run by the lead on `a6b1fa5f` with headless Chrome against `next dev`, a seeded signed-out story whose first chapter was held by a lease, no provider keys, at 1280×800 and 390×844. Both widths gave the same results.

| Check | Result |
|---|---|
| Settled cadence | 4 status reads in 10 s |
| Status read stalled 20 s (chapter table locked) | at most 1 read in flight |
| First 1.5 s after the stall cleared | 0 reads (the previous `Reader.tsx` sent 8 queued reads) |
| Tab hidden for 8 s | 0 reads |
| Tab shown again | 1 read within 0.7 s |
| Choice after the chapter was completed | recorded once |
| Console errors, failed requests, horizontal overflow | none |

After the choice the next chapter showed "We could not finish the next chapter" because the fixture has no provider key. Not covered: focus recovery, an ended story's frontispiece polling, real devices and screen readers.
