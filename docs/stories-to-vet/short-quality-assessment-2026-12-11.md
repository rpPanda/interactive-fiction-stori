# Short-story quality assessment — 11 December 2026

## Scope and evidence

This is a read of six complete, repository-stored short-story outputs, not a
claim about production-reader experience. The five legacy stories below were
generated on 9 December 2026 from `main` at `3c0cb25`, before the story fixes
at `c1ccec5`. Their planner was Terra high; they were played with a fixed
two-choice route using the then-current writer. They are historical examples,
not current-pipeline baselines. The sixth is the matched-run Holmes example
`quality/1-holmes-altered-order.md`; it is also not a run of the final landed
settings. Its notes explicitly say it used a 1,400–1,800-word range and a
numeric cadence line, rather than the landed 1,200–1,600 range and anchor-only
guidance.

I read the five full legacy outputs and the sixth output's summary and available
matched-story judge/stats. The legacy artifacts describe a single chosen route
per story; their plans contain alternatives, but prose for those alternatives
is not available here. Other evidence includes the three matched-plan
before/after prose comparisons in `quality/` and the blind, scene-level prose
bench in `eval/prose-bench/verdict-2026-12-09.md`. These are useful signals,
not repeatable evaluations of complete short stories at current settings.
No live database or production data was accessed, and no paid model calls were
made.

## Six-story read

| Story | World; protagonist; telling | Route / ending | Grounded observations |
|---|---|---|---|
| `1-holmes-solved.md`, *The Note in Blue Paper* | Holmes; Tom Varley, cab driver; grim, second person | Search alley → accuse Hester; solved | The coal-box clue is legible and the debt deadline gives urgency. The chapter-2 dialogue invents an off-route conversation; Hester's sewing-machine motive is absent from the outcome; the plan's key-cutter is conflated with the culprit's sister. Resolution relies on a written account, as do stories 2 and 3. |
| `2-holmes-wrong.md`, *The Watch in the Drawer* | Holmes; Ruth Ashby, pawnbroker; dry/wary, third person | Question Bell → accuse Finch; wrong | The accusation has a concrete cost (Finch loses her job; Ruth pays Bell), so the wrong ending lands. But early choices name Vale and a relief office before the story introduces them; a stated seven-pound sum becomes £17 10s; and the final anonymous letter supplies the answer without an evidentiary route. |
| `3-holmes-escaped.md`, *The Missing Delivery Receipt* | Holmes; Agnes Pell, typewriter girl; tense, third person | Examine dock records → wait; escaped | The wait lets Vane leave and costs Agnes her place, making the lost ending consequential. The story uses a telephone in 1889, has a choice referring to an unseen Barlow in the wrong person, and calls Barlow a carter in the epilogue although the plan calls him a watchman. The truth arrives in Vane's later letter. |
| `4-austen-caught.md`, *The Promise in the Writing Table* | *Pride and Prejudice*; Kitty Brandon, governess; warm, second person | Examine table → search luggage; caught | Household detail and the immediate threat to Kitty's wages make the setting and stakes clear. Since Kitty never learns the culprit, the ending steps outside her viewpoint to state the answer. Its closing passage inventories characters, a repeated shape noted across all five legacy stories. |
| `5-austen-unproven.md`, *The Letter on the Hall Table* | *Pride and Prejudice*; Harriet Lowe, clergyman's niece; wry, third person | Question household → accuse Frances; unproven | The accusation remains genuinely unproven on the route because Harriet misses the culprit clue; the false suspect's wage secret is human and not equivalent to guilt. The ending nevertheless reveals the truth from outside Harriet's knowledge. Its planned blue-thread clue echoes story 4's blue-thread clue, but this route does not find it. |
| `quality/1-holmes-altered-order.md`, *The Altered Order* | Holmes; Agnes Marlow, typewriter girl; tense, third person | Gresham office → accuse Gresham; hopeful | This is a matched-plan/route prose comparison against `novel-first/1-holmes-hopeful.md`, not an independent route. It removes the older story's clock-stamp openings, but chapters grow from 1,306/1,394/2,271 to 1,614/1,687/2,751 words. A single blind judge held voice level (2.7/2.7), rated craft lower (3.7/2.7), and rejected the ending chapter for restarting an ended scene. Its author notes explicitly flag that the final landed settings were not used. |

The legacy metadata says each story read about 4.1–4.6k words and spent
$0.257–$0.296 including plans. Several title calls timed out. The sixth read
about 5.5k words and its recorded telling cost was $0.277. These are historical
run reports, not cost or latency expectations for current runs.

## Comparisons and judgment

The three matched-plan comparisons in `quality/judge.md` provide limited but
relevant evidence: voice stayed level in the one-judge, three-chapters-per-side
samples; craft/rank worsened for Holmes and Styles, while Pride and Prejudice
was close. The notes repeatedly identify overlong repeated handling of the same
object and scene restarts. However, the comparison is confounded by longer
chapter targets and predates the final settings. `quality/stats.md` likewise
reports fewer timestamp openings but longer chapters and more dialogue in those
pre-final samples. The 9 December prose bench favors Terra high over Luna high
in its small scene-level sample, but it is not a whole-story comparison and
does not establish a current short-story change.

Human reading of the five legacy stories suggests recurring artifact-level
issues: off-page convenient evidence or confession, occasional continuity /
cast mismatches, choice labels that presume unseen context, and viewpoint
breaks in the two endings where the protagonist cannot learn the truth. The
fixed routes also show distinct consequences and some effective stakes; they
do not support a rigid plot formula. Since these outputs predate fixes and no
comparable current-pipeline outputs or alternative-route prose are available,
they cannot establish that these weaknesses persist or that a prompt change
would improve them.

**No creative prompt, model, or agent change is justified by this evidence.**
Keep author and model creative control; do not convert the observed examples
into required plot beats. The next useful comparison is owner-selected
short-story routes run with the currently deployed settings, using identical
plans/routes on both sides of any proposed change and a small agreed spend cap.
Until those examples exist, current quality, alternative-route coherence, and
before/after improvement remain unverified.
