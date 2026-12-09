"""Draws the ifstori logo directions as outlined SVG (no font needed to display them).

Run from the repo root:  PYTHONPATH=<dir with brotli> python3 docs/landing/logo/make-logos.py
Needs fontTools and brotli. Reads Schibsted Grotesk (SIL Open Font License) from the reader journey's assets,
sets it at weight 800 and writes the files next to this script.
"""
import math
import os
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

HERE = os.path.dirname(os.path.abspath(__file__))
FONT = os.path.join(HERE, "../../journeys/reader/src/assets/schibsted-grotesk.woff2")

font = instancer.instantiateVariableFont(TTFont(FONT), {"wght": 800})
gs = font.getGlyphSet()
cmap = font.getBestCmap()
upm = font["head"].unitsPerEm
hmtx = font["hmtx"]


def glyph(ch):
    return cmap[ord(ch)]


def bounds(name):
    bp = BoundsPen(gs)
    gs[name].draw(bp)
    return bp.bounds


def outline(name, x, baseline, scale):
    """Path data for one glyph, left origin at x, baseline y, y flipped for SVG."""
    pen = SVGPathPen(gs, ntos=lambda v: ("%.2f" % v).rstrip("0").rstrip("."))
    gs[name].draw(TransformPen(pen, (scale, 0, 0, -scale, x, baseline)))
    return pen.getCommands()


def word(text, size, tracking=-0.045):
    """Path data for a word, left at 0, baseline at 0; returns (d, advance width, ink bounds)."""
    s = size / upm
    x = 0.0
    parts = []
    for ch in text:
        n = glyph(ch)
        parts.append(outline(n, x, 0, s))
        x += hmtx[n][0] * s + tracking * size
    return " ".join(parts), x - tracking * size


def ink_x(text, size, tracking=-0.045):
    """Left and right ink edges of a word (so a mark can be placed without side-bearing)."""
    s = size / upm
    left = bounds(glyph(text[0]))[0] * s
    adv = word(text, size, tracking)[1]
    right = adv - (hmtx[glyph(text[-1])][0] - bounds(glyph(text[-1]))[2]) * s
    return left, right


def svg(w, h, body, title, fill="#111111", extra=""):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w:g} {h:g}" role="img" aria-labelledby="t"{extra}>'
            f'<title id="t">{title}</title><g fill="{fill}">{body}</g></svg>\n')


def write(name, content):
    with open(os.path.join(HERE, name), "w") as f:
        f.write(content)


def poly(points):
    return "M" + "L".join(f"{x:.2f},{y:.2f}" for x, y in points) + "Z"


def bar(x1, y1, x2, y2, w):
    """A square-ended thick line as a polygon."""
    dx, dy = x2 - x1, y2 - y1
    n = math.hypot(dx, dy)
    nx, ny = -dy / n * w / 2, dx / n * w / 2
    return poly([(x1 + nx, y1 + ny), (x2 + nx, y2 + ny), (x2 - nx, y2 - ny), (x1 - nx, y1 - ny)])


XH = bounds(glyph("o"))[3]            # x-height in font units
ASC = bounds(glyph("f"))[3]           # ascender height of f
DOTLESS = "dotlessi" if "dotlessi" in font.getGlyphOrder() else None

# ---------- the wordmark ----------
# Wordmark at a nominal size of 100 units, baseline at y = 78.
SIZE = 100
wd, wadv = word("ifstori", SIZE)
l, r = ink_x("ifstori", SIZE)
asc_u = ASC * SIZE / upm
pad = 4
W_X0 = l
W_W = r - l
W_H = asc_u + pad * 2
word_plain = f'<path transform="translate({-W_X0 + pad:.2f} {asc_u + pad:.2f})" d="{wd}"/>'
WORD_VB = (W_W + pad * 2, W_H)

# ---------- direction 1: the fraction (i over a bar over f) ----------
# The 1/1 mark's own device: one letter over a bar over another, so the imprint's logic carries on.
def mark1(box_h=100, w=60):
    gi, gf = glyph("i"), glyph("f")
    bi, bf = bounds(gi), bounds(gf)
    letter_h = 38.0
    s_i = letter_h / (bi[3] - bi[1])
    s_f = letter_h / (bf[3] - bf[1])
    cx = w / 2
    # i
    xi = cx - (bi[0] + bi[2]) / 2 * s_i
    di = outline(gi, xi, letter_h + bi[1] * 0 + 0, s_i)
    # f sits lower
    xf = cx - (bf[0] + bf[2]) / 2 * s_f
    df = outline(gf, xf, box_h, s_f)
    di = outline(gi, xi, letter_h, s_i)
    barh = 10
    by = (box_h - barh) / 2
    return f'<path d="{di}"/><path d="M4,{by:.2f}h{w - 8}v{barh}h-{w - 8}z"/><path d="{df}"/>', w, box_h


# ---------- direction 2: the branch ----------
# A stem with a square dot above it (an i) and one branch peeling off at 45 degrees: a path that can go two ways.
def mark2():
    sw = 17
    x0 = 24
    dot = f'M{x0},4h{sw}v{sw}h-{sw}z'
    stem = f'M{x0},{4 + sw + 7}h{sw}v{100 - 4 - sw - 7}h-{sw}z'
    branch = bar(x0 + sw / 2, 74, x0 + sw / 2 + 40, 34, sw)
    # square the branch's end off vertically so it reads as a cut, not a spike
    return f'<path d="{dot} {stem}"/><path d="{branch}"/>', 80, 100


# ---------- direction 3: bookends ----------
# ifstori begins and ends with an i. Two i's with square dots stand as bookends, and a book (a cover, its band cut off
# by a thin gap) stands between them.
def mark3():
    sw = 14
    xa = 6
    bx, bw = xa + sw + 6, 30
    xb = bx + bw + 6
    parts = []
    for x in (xa, xb):
        parts.append(f'M{x},4h{sw}v{sw}h-{sw}z M{x},{4 + sw + 6}h{sw}v{100 - 4 - sw - 6}h-{sw}z')
    # the book: a cover at 1 : 1.55, its band cut off by a gap
    top = 100 - bw * 1.55
    parts.append(f'M{bx},{top:.2f}h{bw}v11h-{bw}z M{bx},{top + 17:.2f}h{bw}v{100 - top - 17:.2f}h-{bw}z')
    return f'<path d="{" ".join(parts)}"/>', xb + sw + 6, 100


def square_i_wordmark():
    """ifstori with both i's drawn with square dots, to go with the bookends mark."""
    s = SIZE / upm
    x = 0.0
    parts = []
    stem_w = None
    for ch in "ifstori":
        n = glyph(ch)
        if ch == "i":
            b = bounds(DOTLESS or n)
            stem = b[2] - b[0]
            gname = DOTLESS or n
            parts.append(outline(gname, x, 0, s))
            # square dot, one stem wide, sitting where the font's tittle would
            sq = stem * s
            top = XH * s + 0.14 * SIZE
            dx = x + b[0] * s
            parts.append(poly([(dx, -top - sq), (dx + sq, -top - sq), (dx + sq, -top), (dx, -top)]))
        else:
            parts.append(outline(n, x, 0, s))
        x += hmtx[n][0] * s - 0.045 * SIZE
    l_, r_ = ink_x("ifstori", SIZE)
    top_y = max(ASC * s, (XH * s + 0.14 * SIZE + 0.2 * SIZE)) + pad
    d = " ".join(parts)
    return f'<path transform="translate({-l_ + pad:.2f} {top_y:.2f})" d="{d}"/>', (r_ - l_ + pad * 2, top_y + pad)


def lockup(mark_body, mw, mh, word_body, ww, wh, mark_scale_to_word=1.0, gap=None):
    """Mark at the left, wordmark to its right, both vertically centred."""
    mh_s = wh * mark_scale_to_word
    k = mh_s / mh
    g = gap if gap is not None else wh * 0.28
    total_h = max(wh, mh_s)
    body = (f'<g transform="translate(0 {(total_h - mh_s) / 2:.2f}) scale({k:.4f})">{mark_body}</g>'
            f'<g transform="translate({mw * k + g:.2f} {(total_h - wh) / 2:.2f})">{word_body}</g>')
    return body, mw * k + g + ww, total_h


def recolour(content, ink, bg=None):
    return content.replace('fill="#111111"', f'fill="{ink}"')


# ----- write -----
for n, (mark, label) in {
    1: (mark1(), "fraction"),
    2: (mark2(), "branch"),
    3: (mark3(), "bookends"),
}.items():
    mb, mw, mh = mark
    if n == 3:
        wb, (ww, wh) = square_i_wordmark()
    else:
        wb, (ww, wh) = word_plain, WORD_VB
    lb, lw, lh = lockup(mb, mw, mh, wb, ww, wh, mark_scale_to_word=1.9 if n == 1 else 1.7)
    for tone, ink in (("", "#111111"), ("-white", "#ffffff")):
        write(f"mark-{n}-{label}{tone}.svg", svg(mw, mh, mb, f"ifstori", ink))
        write(f"logo-{n}-{label}{tone}.svg", svg(lw, lh, lb, "ifstori", ink))
        write(f"wordmark-{n}-{label}{tone}.svg", svg(ww, wh, wb, "ifstori", ink))
    # favicon: the mark on an ink tile, white; the 1/1 mark's tile is rounded, so this one is too
    k = 64 / mh
    tile_w = 100
    body = (f'<rect width="100" height="100" rx="18" fill="#111111"/>'
            f'<g fill="#FFFFFF" transform="translate({(100 - mw * k) / 2:.2f} {(100 - mh * k) / 2:.2f}) scale({k:.4f})">{mb}</g>')
    write(f"favicon-{n}-{label}.svg",
          f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" role="img" aria-labelledby="t"><title id="t">ifstori</title>{body}</svg>\n')
print("wrote", len(os.listdir(HERE)), "files")
