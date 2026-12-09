"""Writes logo-1.html, logo-2.html, logo-3.html: one sheet per direction, from the SVGs make-logos.py wrote."""
import os

HERE = os.path.dirname(os.path.abspath(__file__))

DIRECTIONS = {
    1: ("fraction", "The fraction", "i over a bar over f, the 1/1 mark’s own device carried on, with the plain wordmark.",
        "The stacked fraction was the imprint’s idea (one over one). Here the letters say “if”, so the family resemblance survives the rename."),
    2: ("branch", "The branch", "An i whose stem sends one branch off at 45 degrees: a path that can go two ways, with the plain wordmark.",
        "It is the choice point after every chapter, drawn as the smallest possible thing."),
    3: ("bookends", "Bookends", "ifstori begins and ends with an i. Two i’s with square dots stand as bookends with a book between them (a cover, its band cut off by a gap); the wordmark’s i’s take the same square dots.",
        "The quietest of the three, and the one that says “book” and “i” at once."),
}

PAGE = """<!doctype html>
<html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=1000">
<title>ifstori logo, direction {n}: {name}</title>
<style>
@font-face {{ font-family: "Schibsted Grotesk"; font-weight: 400 900; src: url(../../journeys/reader/src/assets/schibsted-grotesk.woff2) format("woff2"); }}
:root {{ --board: #c6c8c3; --ink: #111; --ink2: #363833; --mystery: #f2b705; --adv: #2337c6; --rom: #b3123a; }}
* {{ box-sizing: border-box; }}
body {{ margin: 0; width: 1000px; padding: 28px 32px 32px; background: #e4e5e1; color: var(--ink); font: 400 15px/1.45 "Schibsted Grotesk", system-ui, sans-serif; }}
h1 {{ margin: 0; font-size: 30px; line-height: 1; letter-spacing: -0.03em; font-weight: 800; }}
h1 span {{ color: var(--ink2); font-weight: 600; letter-spacing: 0; font-size: 18px; margin-left: 10px; }}
.idea {{ margin: 8px 0 0; max-width: 760px; }}
.why {{ margin: 2px 0 0; color: var(--ink2); max-width: 760px; }}
h2 {{ margin: 26px 0 8px; font-size: 12px; letter-spacing: 0.09em; text-transform: uppercase; font-weight: 800; color: var(--ink2); }}
.pair {{ display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }}
.g {{ padding: 18px 20px; }}
.light {{ background: var(--board); color: var(--ink); }}
.dark {{ background: var(--ink); color: #d3d5d0; }}
.mast {{ display: flex; align-items: center; justify-content: space-between; min-height: 44px; }}
.mast img {{ height: 28px; width: auto; display: block; }}
.mast nav {{ display: flex; gap: 18px; font-weight: 600; font-size: 14px; }}
.mast nav a {{ text-decoration: underline; text-decoration-thickness: 2px; text-underline-offset: 0.3em; }}
.big {{ display: flex; align-items: center; justify-content: space-between; gap: 24px; }}
.big .l {{ height: 72px; width: auto; }}
.big .m {{ height: 88px; width: auto; }}
.tabs {{ display: flex; flex-direction: column; gap: 10px; }}
.tab {{ display: flex; align-items: center; gap: 10px; padding: 6px 12px; font-size: 13px; width: 250px; }}
.tab.light {{ background: #f1f2ef; }} .tab.dark {{ background: #2a2b29; color: #ddd; }}
.fav {{ display: flex; align-items: flex-end; gap: 22px; }}
.fav figure {{ margin: 0; text-align: center; font-size: 12px; color: var(--ink2); }}
.fav .dark figure, .dark .fav figure {{ color: #a9aca6; }}
.fav img {{ display: block; margin: 0 auto 4px; }}
.covers {{ display: flex; gap: 22px; align-items: flex-start; }}
.cover {{ width: 190px; aspect-ratio: 1 / 1.55; background: var(--band); color: var(--bi); box-shadow: 0 1px 1px rgb(17 17 17 / .16), 0 24px 40px -22px rgb(17 17 17 / .55); display: grid; grid-template-rows: auto 1fr auto; container-type: inline-size; overflow: hidden; }}
.cover .top {{ display: flex; align-items: center; gap: 3.2cqw; height: 18.5cqw; padding: 0 6cqw; font-weight: 800; font-size: 3.7cqw; letter-spacing: 0.09em; text-transform: uppercase; white-space: nowrap; }}
.cover .top img {{ height: 11cqw; width: auto; display: block; }}
.cover .top .no {{ margin-left: auto; letter-spacing: 0.02em; }}
.cover .pic {{ background: color-mix(in oklab, var(--band) 16%, #e2e3df); }}
.cover .b {{ padding: 5cqw 6cqw 6cqw; font-weight: 800; font-size: 8.8cqw; line-height: .98; letter-spacing: -0.025em; }}
.note {{ margin-top: 10px; font-size: 13px; color: var(--ink2); }}
.dark .note {{ color: #a9aca6; }}
</style></head><body>
<h1>{n}. {name}<span>ifstori logo direction</span></h1>
<p class="idea">{idea}</p>
<p class="why">{why}</p>

<h2>Header size · light and dark</h2>
<div class="pair">
  <div class="g light"><div class="mast"><img src="logo-{n}-{label}.svg" alt="ifstori"><nav><a>Bring your book</a><a>Sign in</a></nav></div></div>
  <div class="g dark"><div class="mast"><img src="logo-{n}-{label}-white.svg" alt="ifstori"><nav><a>Bring your book</a><a>Sign in</a></nav></div></div>
</div>

<h2>Large · lockup, mark, wordmark</h2>
<div class="pair">
  <div class="g light big"><img class="l" src="logo-{n}-{label}.svg" alt=""><img class="m" src="mark-{n}-{label}.svg" alt=""></div>
  <div class="g dark big"><img class="l" src="logo-{n}-{label}-white.svg" alt=""><img class="m" src="mark-{n}-{label}-white.svg" alt=""></div>
</div>

<h2>Small · favicon at 32 and 16 pixels, and enlarged</h2>
<div class="pair">
  <div class="g light"><div class="tabs"><div class="tab light"><img src="favicon-{n}-{label}.svg" width="16" height="16" alt="">ifstori</div></div>
    <div class="fav" style="margin-top:14px"><figure><img src="favicon-{n}-{label}.svg" width="32" height="32" alt="">32</figure><figure><img src="favicon-{n}-{label}.svg" width="16" height="16" alt="">16</figure><figure><img src="favicon-{n}-{label}.svg" width="96" height="96" alt="">enlarged</figure></div></div>
  <div class="g dark"><div class="tabs"><div class="tab dark"><img src="favicon-{n}-{label}.svg" width="16" height="16" alt="">ifstori</div></div>
    <div class="fav" style="margin-top:14px"><figure><img src="favicon-{n}-{label}.svg" width="32" height="32" alt="">32</figure><figure><img src="favicon-{n}-{label}.svg" width="16" height="16" alt="">16</figure><figure><img src="favicon-{n}-{label}.svg" width="96" height="96" alt="">enlarged</figure></div></div>
</div>

<h2>On a cover · the mark in the top band, imprint line kept</h2>
<div class="pair">
  <div class="g light"><div class="covers">
    <div class="cover" style="--band:var(--mystery);--bi:#111"><div class="top"><img src="mark-{n}-{label}.svg" alt="">Edition of One<span class="no">No. 0412</span></div><div class="pic"></div><div class="b">The Altered Order</div></div>
    <div class="cover" style="--band:var(--adv);--bi:#fff"><div class="top"><img src="mark-{n}-{label}-white.svg" alt="">Edition of One<span class="no">No. 0413</span></div><div class="pic"></div><div class="b">Sample title</div></div></div>
    <p class="note">Mystery band, ink mark; adventure band, white mark.</p></div>
  <div class="g dark"><div class="covers">
    <div class="cover" style="--band:var(--rom);--bi:#fff"><div class="top"><img src="mark-{n}-{label}-white.svg" alt="">Edition of One<span class="no">No. 0414</span></div><div class="pic"></div><div class="b">Sample title</div></div>
    <div class="cover" style="--band:var(--mystery);--bi:#111"><div class="top"><img src="mark-{n}-{label}.svg" alt="">Edition of One<span class="no">No. 0415</span></div><div class="pic"></div><div class="b">Sample title</div></div></div>
    <p class="note">The same covers, standing on the ink ground.</p></div>
</div>
</body></html>
"""

for n, (label, name, idea, why) in DIRECTIONS.items():
    with open(os.path.join(HERE, f"logo-{n}.html"), "w") as f:
        f.write(PAGE.format(n=n, label=label, name=name, idea=idea, why=why))
print("sheets written")
