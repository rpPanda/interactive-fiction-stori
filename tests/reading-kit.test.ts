import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import * as kitParts from "@/app/t/[slug]/read/KitParts";
import { kitWorn } from "@/app/t/[slug]/read/worn-kit";
import { chapterNumber, legendOf, ornamentBytes, ORNAMENTS, peopleMet, roman, runningHead, startsScene, type OrnamentName } from "@/app/t/[slug]/read/kit-marks";
import { checkKit, kitFromLook, type Kit } from "@/lib/kit";
import { groupsOf, kitData } from "@/lib/kit-style";
import {
  ARRIVALS,
  ASSET_BYTES,
  CHAPTER_NUMBERS,
  CHOICE_MARKS_EXTRA,
  CLOSE_MARKS,
  DEFAULT_GROUPS,
  FIGURES,
  FIRST_LINES,
  HEADING_ALIGNS,
  SECTION_MARKS,
  HEADING_CASES,
  HEADPIECES,
  INITIALS,
  JUSTIFICATIONS,
  PARAGRAPHS,
  REDUCED_FORM,
  REVEALS,
  SCENE_BREAKS,
  TEXTURES,
  TOLD_STYLES,
  WHOS_WHO,
  DOCUMENT_RULES,
  DOCUMENT_TINTS,
} from "@/lib/kit-vocab";
import { checkLook, CHOICE_MARKS, CLOSES, CONTRAST_PAIRS, contrast, lookData, lookStyle, LookSchema, MIN_CONTRAST, type Look } from "@/lib/look";
import { COLUMN_REM, nightColors, nightOf, nightStyle, NEUTRAL_NIGHT, textStep, textStyle, TEXT_STEPS } from "@/lib/reading-kit";
import { PUBLISHED, PUBLISHED_KITS } from "@/lib/published-looks";
import { NEUTRAL_LOOK } from "@/src/looks/current";
import { checkEntry } from "@/src/library/schema";
import { COMFORT_VALUES, keyKind, NIGHT_KEY, shouldTakeServer, TEXT_STEP_KEY } from "@/src/library/keys";

const css = readFileSync(path.resolve("app/t/[slug]/read/read.module.css"), "utf8");

/** The block of an at-rule, by its prelude, brace-matched. */
function blockOf(source: string, prelude: string) {
  const at = source.indexOf(prelude);
  expect(at, prelude).toBeGreaterThanOrEqual(0);
  let depth = 0;
  for (let i = source.indexOf("{", at); i < source.length; i++) {
    if (source[i] === "{") depth++;
    if (source[i] === "}" && --depth === 0) return source.slice(source.indexOf("{", at) + 1, i);
  }
  throw new Error(`${prelude} is not closed`);
}

const drafted = readdirSync("lib/look-drafts")
  .filter((f) => f !== "sources.json")
  .flatMap((f) => (JSON.parse(readFileSync(path.join("lib/look-drafts", f), "utf8")) as { candidates: { look: unknown }[] }).candidates.map((c) => c.look))
  .map((d) => checkLook(d).look!);

/** A look at the edges of every bound: nothing in it is a published look's, so nothing about the maths can lean on them. */
const edge = (colors: Look["colors"], body: Partial<Look["body"]> = {}): Look => ({ ...NEUTRAL_LOOK, colors, body: { ...NEUTRAL_LOOK.body, ...body } });
const SYNTHETIC: Look[] = [
  edge({ ground: "#ffffff", leaf: "#f0f0f0", ink: "#000000", ink2: "#4d4d4d", hair: "#cccccc" }, { size: 1, leading: 1.85, measure: 36 }),
  edge({ ground: "#e8f0d8", leaf: "#d6e2c2", ink: "#1d3a12", ink2: "#3b5a2a", hair: "#b5c49a" }, { size: 1.375, leading: 1.4, measure: 24 }),
  edge({ ground: "#f6e3a1", leaf: "#ecd27c", ink: "#3d2a00", ink2: "#5c4208", hair: "#d6bd62" }),
  edge({ ground: "#101820", leaf: "#1a242e", ink: "#e8eef2", ink2: "#aab6bf", hair: "#2f3d49" }), // already a dark page
];

describe("a default kit is today's page", () => {
  it("emits today's variables for a look, and the same for its kit", () => {
    for (const look of [...Object.values(PUBLISHED), NEUTRAL_LOOK, ...drafted]) {
      const old = lookStyle(look) as Record<string, string>;
      expect(lookStyle(kitFromLook(look))).toEqual(old);
      expect(textStyle(look, "standard")).toEqual({}); // the look's own size: nothing set over it
      expect(old).toMatchObject({ "--vignette": "0", "--margin-scale": "1", "--initial-lines": "3", "--arrive-ms": "1900ms", "--reveal-ms": "700ms", "--rise-ms": "900ms" });
    }
  });

  it("emits one fixed set of attributes for the defaults, whichever look wears them", () => {
    const defaults = {
      "data-texture": "none", "data-vignette": "off", "data-justify": "ragged", "data-paragraph": "spaced", "data-first-line": "plain",
      "data-heading-case": "as-set", "data-heading-align": "left", "data-figures": "oldstyle", "data-number": "word", "data-initial": "none",
      "data-epigraph": "none", "data-headpiece": "none", "data-scene": "blank", "data-sections": "heading", "data-legend": "question", "data-told": "italic",
      "data-doc-tint": "none", "data-doc-rule": "hair", "data-doc-letter": "plain", "data-doc-diary": "plain", "data-doc-telegram": "plain",
      "data-doc-testimony": "plain", "data-doc-cutting": "plain", "data-doc-case-file": "plain", "data-arrival": "flood", "data-reveal": "rise",
      "data-tempo": "measured", "data-picture-frequency": "place", "data-cover": "plate", "data-footnotes": "off", "data-whos-who": "journal",
      "data-running-head": "title", "data-night": "none",
    };
    for (const look of [...Object.values(PUBLISHED), NEUTRAL_LOOK]) {
      const { "data-choice-mark": choice, "data-close-mark": close, ...rest } = kitData(look);
      expect(rest).toEqual(defaults);
      expect(choice).toBe(look.marks.choice); // "base" is the look's own
      expect(close).toBe(look.marks.close);
    }
    expect(groupsOf(NEUTRAL_LOOK)).toEqual(DEFAULT_GROUPS);
  });

  it("is a page whose stylesheet keys no rule on a default value, but for the look's own marks", () => {
    const sheet = css.replace(/:not\([^)]*\)/g, "");
    const marks = ["data-choice-mark", "data-close-mark"];
    for (const [attr, value] of Object.entries(kitData(kitFromLook(NEUTRAL_LOOK))).filter(([attr]) => !marks.includes(attr))) expect(sheet.includes(`[${attr}="${value}"]`), `${attr}="${value}"`).toBe(false);
  });

  it("gives a published kit its own words and attributes, and its night variant", () => {
    expect(kitData(PUBLISHED_KITS.holmes)["data-night"]).toBe("available");
    expect(kitWorn(PUBLISHED.holmes)).toBe(PUBLISHED_KITS.holmes);
    expect(kitWorn(PUBLISHED.austen)).toBe(PUBLISHED_KITS.austen);
    expect(kitWorn(structuredClone(PUBLISHED.holmes))).toBe(PUBLISHED_KITS.holmes); // the same look, read by another module
    const logged = { ...structuredClone(PUBLISHED.holmes), name: "A logged look" };
    expect(kitWorn(logged).night).toBeUndefined(); // any other look wears the defaults
    expect(kitWorn(logged).words).toEqual(DEFAULT_GROUPS.words);
  });
});

describe("every value of every variable is a fixed variant", () => {
  // The values the page sets in its markup (a component reading the kit) rather than in its stylesheet.
  const IN_MARKUP: Record<string, readonly string[]> = {
    "data-epigraph": ["source", "invented"],
    "data-headpiece": ["rule", "ornament", "picture"],
    "data-scene": SCENE_BREAKS,
    "data-number": ["roman", "arabic"], // only the text differs (the ornamental number is styled)
    "data-legend": ["name"],
    "data-sections": ["scene"], // a scene mark above a section's heading
    "data-arrival": ["none"], // the page sets no arrival at all
    "data-whos-who": ["margin"], // the people aside is set only when the kit asks, and shown from 1180px
  };

  const LISTS: [string, readonly string[]][] = [
    ["data-texture", TEXTURES], ["data-justify", JUSTIFICATIONS], ["data-paragraph", PARAGRAPHS], ["data-first-line", FIRST_LINES],
    ["data-heading-case", HEADING_CASES], ["data-heading-align", HEADING_ALIGNS], ["data-figures", FIGURES], ["data-number", CHAPTER_NUMBERS],
    ["data-initial", INITIALS], ["data-epigraph", ["none", "source", "invented"]], ["data-headpiece", HEADPIECES], ["data-scene", SCENE_BREAKS],
    ["data-close-mark", [...CLOSE_MARKS.filter((m) => m !== "base"), ...CLOSES]], ["data-choice-mark", [...CHOICE_MARKS_EXTRA.filter((m) => m !== "base"), ...CHOICE_MARKS]],
    ["data-sections", SECTION_MARKS], ["data-legend", ["question", "name"]], ["data-told", TOLD_STYLES], ["data-doc-tint", DOCUMENT_TINTS], ["data-doc-rule", DOCUMENT_RULES],
    ["data-arrival", ARRIVALS], ["data-reveal", REVEALS], ["data-whos-who", WHOS_WHO],
  ];

  it("has a rule in the stylesheet, or a component in the markup, for every non-default value", () => {
    const sheet = css.replace(/:not\([^)]*\)/g, "");
    const defaults = kitData(kitFromLook(NEUTRAL_LOOK)) as Record<string, string>;
    const missing: string[] = [];
    for (const [attr, values] of LISTS) {
      for (const value of values) {
        if (value === defaults[attr] || (IN_MARKUP[attr] ?? []).includes(value)) continue;
        if (!sheet.includes(`[${attr}="${value}"]`)) missing.push(`${attr}="${value}"`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("draws every ornament inside the byte size the vocabulary gives it", () => {
    for (const name of Object.keys(ORNAMENTS) as OrnamentName[]) {
      const cap = ASSET_BYTES[`ornament:${name}`];
      expect(cap, name).toBeGreaterThan(0);
      expect(ornamentBytes(name), name).toBeLessThanOrEqual(cap);
    }
  });

  it("names a chapter's number in each form, and always speaks it in words", () => {
    expect([1, 4, 9, 14, 19, 40, 49, 90, 400].map(roman)).toEqual(["I", "IV", "IX", "XIV", "XIX", "XL", "XLIX", "XC", "CD"]);
    expect(chapterNumber("word", 2, false)).toEqual({ shown: "Chapter two", spoken: "Chapter two" });
    expect(chapterNumber("roman", 3, true)).toEqual({ shown: "Chapter III, the last", spoken: "Chapter three, the last" });
    expect(chapterNumber("arabic", 12, false).shown).toBe("Chapter 12");
    expect(chapterNumber("ornamental", 4, false).shown).toBe("IV");
  });

  it("breaks a scene only where the place changes, and sets the page's own words from the kit", () => {
    expect(startsScene(undefined, "a")).toBe(false); // the first paragraph begins the chapter
    expect(startsScene("a", undefined)).toBe(false);
    expect(startsScene("a", "a")).toBe(false);
    expect(startsScene("a", "b")).toBe(true);
    const parts = { title: "The Lamplighter’s Ledger", world: "Holmes’s London", chapter: "A Visitor" };
    expect([runningHead("title", parts), runningHead("world", parts), runningHead("chapter", parts), runningHead("chapter", { ...parts, chapter: null })]).toEqual([
      "The Lamplighter’s Ledger", "Holmes’s London", "A Visitor", "The Lamplighter’s Ledger",
    ]);
    expect([legendOf("question", "What does Agnes do?", "Agnes"), legendOf("name", "What does Agnes do?", "Agnes"), legendOf("name", "What happens next?", null)]).toEqual([
      "What does Agnes do?", "Agnes", "What happens next?",
    ]);
    const read = [{ id: "a", text: "Mrs Hudson came in.", meets: ["Mrs Hudson"] }];
    expect(peopleMet(read, { people: { "Mrs Hudson": "the landlady", "Tench": "a lamplighter" } }, [])).toEqual([{ name: "Mrs Hudson", part: "the landlady" }]);
  });
});

describe("night reading", () => {
  const floor = (c: Look["colors"]) => CONTRAST_PAIRS.map((p) => contrast(c[p.fg], c[p.bg]));

  it("uses a kit's own night variant, and gives a kit without one a computed page that passes the floor", () => {
    expect(nightOf(PUBLISHED_KITS.holmes)).toBe(PUBLISHED_KITS.holmes.night);
    for (const look of [...Object.values(PUBLISHED), NEUTRAL_LOOK, ...drafted, ...SYNTHETIC]) {
      const night = nightOf(look); // none of these is a kit with a night variant
      expect(night.blend, look.name).toBe("normal");
      for (const ratio of floor(night.colors)) expect(ratio, look.name).toBeGreaterThanOrEqual(MIN_CONTRAST);
      // The same floor as publication: a kit carrying the computed page as its own night variant passes checkKit.
      const kit: Kit = { ...kitFromLook(look), night };
      expect(checkKit(kit).problems, look.name).toEqual([]);
      // It is a night page: darker than the day's, unless the day's is already dark.
      expect(contrast(night.colors.ground, "#000000") <= contrast(look.colors.ground, "#000000"), look.name).toBe(true);
    }
    for (const kit of Object.values(PUBLISHED_KITS)) for (const ratio of floor(kit.night!.colors)) expect(ratio).toBeGreaterThanOrEqual(MIN_CONTRAST);
  });

  it("has a neutral night page that passes the floor too, for where the sums cannot reach it", () => {
    for (const ratio of floor(NEUTRAL_NIGHT)) expect(ratio).toBeGreaterThanOrEqual(MIN_CONTRAST);
    // A day page whose ink and ground are nearly one colour has no night to draw from.
    const muddy = nightColors({ ground: "#9a9a9a", leaf: "#8f8f8f", ink: "#8a8a8a", ink2: "#858585", hair: "#7a7a7a" });
    for (const ratio of floor(muddy)) expect(ratio).toBeGreaterThanOrEqual(MIN_CONTRAST);
  });

  it("sets every night variable for every look, and the page switches to them by the reader's choice or the device's", () => {
    for (const look of [PUBLISHED_KITS.holmes, NEUTRAL_LOOK]) {
      expect(Object.keys(nightStyle(look)).sort()).toEqual(["--night-ground", "--night-hair", "--night-ink", "--night-ink-2", "--night-leaf", "--night-plate-blend", "--night-rule"]);
    }
    expect(nightStyle(PUBLISHED_KITS.holmes)).toMatchObject({ "--night-ground": "#141b26", "--night-plate-blend": "normal" });
    const tokens = ["--ground", "--leaf", "--ink", "--ink-2", "--rule", "--hair"].map((t) => `${t}: var(${t.replace("--", "--night-")}) !important`);
    const explicit = blockOf(css, '.page[data-mode="night"]');
    const auto = blockOf(blockOf(css, "@media (prefers-color-scheme: dark)"), '.page[data-mode="auto"]');
    for (const token of tokens) {
      expect(explicit).toContain(token);
      expect(auto).toContain(token);
    }
  });

  it("dims a plate on a dark page, and lays it by the night blend", () => {
    const rule = blockOf(css, ".page[data-dark] .plate img");
    expect(rule).toMatch(/filter:\s*brightness\(0\.\d+\)/);
    expect(rule).toContain("mix-blend-mode: var(--night-plate-blend)");
    expect(blockOf(css, ".page[data-dark] .journal::backdrop")).toContain("#000000");
  });
});

describe("text size", () => {
  const looks: Look[] = [...Object.values(PUBLISHED), NEUTRAL_LOOK, ...drafted, ...SYNTHETIC];

  it("stays inside the floor at every step, for every look, and keeps the measure inside the column", () => {
    for (const look of looks) {
      for (const step of TEXT_STEPS) {
        const body = textStep(look.body, step);
        expect(LookSchema.shape.body.safeParse(body).success, `${look.name} ${step}`).toBe(true);
        expect(body.measure * body.size, `${look.name} ${step}`).toBeLessThanOrEqual(COLUMN_REM);
        expect(checkLook({ ...look, body }).problems, `${look.name} ${step}`).toEqual(checkLook(look).problems);
      }
      const [small, standard, large] = TEXT_STEPS.map((s) => textStep(look.body, s));
      expect(standard).toEqual({ ...look.body, measure: Math.min(look.body.measure, Math.floor(COLUMN_REM / look.body.size)) });
      expect(small.size).toBeLessThanOrEqual(standard.size);
      expect(large.size).toBeGreaterThanOrEqual(standard.size);
      expect(large.leading).toBeLessThanOrEqual(standard.leading); // larger text takes less leading, smaller more
      expect(small.leading).toBeGreaterThanOrEqual(standard.leading);
    }
    // A published look's own steps are the two published sizes, one rem fraction either side.
    expect(textStep(PUBLISHED.holmes.body, "large")).toMatchObject({ size: 1.375, leading: 1.59, measure: 27 });
    expect(textStep(PUBLISHED.holmes.body, "small")).toMatchObject({ size: 1.0625, leading: 1.65, measure: 32 });
  });

  it("sets nothing for the look's own size, and the three body variables for the others", () => {
    expect(textStyle(PUBLISHED.holmes, "standard")).toEqual({});
    expect(textStyle(PUBLISHED.holmes, "large")).toEqual({ "--body-size": "1.375rem", "--leading": "1.59", "--measure": "27em" });
  });

  it("remembers night and size per browser, and per account through the library", () => {
    expect([keyKind(NIGHT_KEY), keyKind(TEXT_STEP_KEY)]).toEqual(["comfort", "comfort"]);
    for (const [key, values] of Object.entries(COMFORT_VALUES)) {
      for (const value of values) expect(checkEntry({ key, value }, Date.now()).ok, `${key}=${value}`).toBe(true);
      expect(checkEntry({ key, value: "dark" }, Date.now()).ok, key).toBe(false);
    }
    expect(checkEntry({ key: NIGHT_KEY, value: "large" }, Date.now()).ok).toBe(false);
    // Last write wins: the server's copy stands unless this browser changed the key since it last pushed it.
    expect(shouldTakeServer(NIGHT_KEY, "night", "", "night")).toBe(true);
    expect(shouldTakeServer(NIGHT_KEY, "night", "", "")).toBe(false);
  });
});

describe("the reader's keys and the Space hint", () => {
  it("turns the page on a Space press only on the reading surface, never a repeat, a selection, a modifier or a prevented press", async () => {
    const { spaceContinues, SPACE_OWNERS } = await import("@/app/t/[slug]/read/Reader");
    const press = { key: " ", repeat: false, shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, defaultPrevented: false };
    expect(spaceContinues(press, true, "")).toBe(true);
    expect(spaceContinues(press, false, "")).toBe(false); // a focused control, a field, a link or a dialog keeps its own Space
    expect(spaceContinues(press, true, "a passage")).toBe(false); // selected text is not turned over
    for (const change of [{ repeat: true }, { shiftKey: true }, { metaKey: true }, { ctrlKey: true }, { altKey: true }, { defaultPrevented: true }, { key: "j" }]) {
      expect(spaceContinues({ ...press, ...change }, true, ""), JSON.stringify(change)).toBe(false);
    }
    // Only interactive roles keep Space: a non-interactive role on an ancestor does not switch the page off.
    expect(SPACE_OWNERS).toMatch(/button, a, summary, dialog/);
    expect(SPACE_OWNERS).toContain("[role~=button]");
    expect(SPACE_OWNERS).not.toMatch(/\[role\]|\[role="?(group|status)/);
  });

  it("shows the Space hint only where a keyboard is likely, and hides it everywhere else", () => {
    expect(css).toMatch(/\.key \{\s*display: none;/);
    expect(blockOf(css, "@media (any-hover: hover) and (any-pointer: fine)")).toMatch(/\.key \{\s*display: inline;/);
  });

  it("decides focus from the render an explicit continuation caused, and a poll never moves it", async () => {
    const { focusMove } = await import("@/app/t/[slug]/read/Reader");
    const reading = { free: true, ending: false, choices: false, continues: false };
    expect(focusMove({ continued: true }, { ...reading, choices: true })).toBe("legend"); // the press reveals the choices
    expect(focusMove({ continued: true }, { ...reading, ending: true })).toBe("ending"); // the press reveals the ending
    expect(focusMove({ continued: true }, reading)).toBe("anchor"); // the press leaves the reader waiting where Continue was
    expect(focusMove({ continued: true }, { ...reading, continues: true })).toBeNull(); // Continue is still there: focus stays where it is
    expect(focusMove({ continued: true }, { ...reading, free: false, choices: true })).toBeNull(); // focus is on another element (free: on the body or the anchor)
    for (const shows of [reading, { ...reading, choices: true }, { ...reading, ending: true }, { ...reading, continues: true }]) {
      expect(focusMove({ continued: false }, shows)).toBeNull(); // a poll brings what it brings: focus is left alone
    }
  });

  it("moves focus to the told line after a choice only where the press left it, and never while the journal is open", async () => {
    const { shouldMoveToldFocus } = await import("@/app/t/[slug]/read/Reader");
    const plain = (tagName: string) => ({ tagName, contains: () => false });
    const choice = plain("BUTTON");
    const inside = plain("EM");
    const told: { tagName: string; contains(node: unknown): boolean } = { tagName: "P", contains: (node) => node === told || node === inside };
    const body = plain("BODY");
    expect(shouldMoveToldFocus(choice, choice, told, false)).toBe(true); // the pressed choice still has focus
    expect(shouldMoveToldFocus(body, choice, told, false)).toBe(true); // the choice has gone and focus fell to the body
    expect(shouldMoveToldFocus(null, choice, told, false)).toBe(true);
    expect(shouldMoveToldFocus(inside, choice, told, false)).toBe(true); // already in the told line
    expect(shouldMoveToldFocus(plain("A"), choice, told, false)).toBe(false); // the reader went to another control
    expect(shouldMoveToldFocus(body, choice, told, true)).toBe(false); // the journal is open
  });

  it("gives the cue the arrival's ink, as the running head has, so it reads on the band", () => {
    expect(css).toMatch(/\.page\[data-arrive\] \.cue \{\s*color: inherit;/);
  });

  it("parks focus on a wait's anchor with no outline of its own", () => {
    expect(css).toMatch(/\.page \.anchor:is\(:focus, :focus-visible\) \{\s*outline: none;/);
  });
});

describe("motion has a reduced form for every value", () => {
  const reduced = blockOf(css, "@media (prefers-reduced-motion: reduce)");

  it("turns each arrival into a fade or nothing, and each reveal into a fade", () => {
    for (const arrival of ARRIVALS) expect(["fade", "none"], arrival).toContain(REDUCED_FORM.arrival[arrival]);
    for (const reveal of REVEALS) expect(REDUCED_FORM.reveal[reveal], reveal).toBe("fade");
  });

  it("covers every value of data-arrival and data-reveal with a selector that outranks its variant", () => {
    expect(reduced).toContain(".page[data-arrival][data-arrive=\"settle\"]");
    expect(reduced).toContain(".page[data-reveal] :is(:is(.beat, .line)[data-new], .choices, .chapter + .chapter)");
    // The running head and Continue fade in over the reduced duration, whatever the tempo.
    expect(reduced).toMatch(/\.page\[data-arrival\]\[data-arrive="settle"\] :is\(\.running, \.samples, \.continue, \.band\) \{\s*transition: opacity var\(--reduced-ms, 300ms\) linear 0ms/);
    expect(reduced).toMatch(/animation: fade var\(--reduced-ms, 300ms\) linear both/);
    expect(reduced).toContain("var(--settle-reduced-ms, 450ms)");
    // Each motion the stylesheet defines is a keyframe the reduced form replaces: rise, fade and bleed.
    for (const name of ["beat", "fade", "bleed", "arrive"]) expect(css).toContain(`@keyframes ${name}`);
    // The arrival's texture and shading fade without a transition.
    expect(reduced).toMatch(/\.page::before,\s*\.page::after\s*\{\s*transition: none/);
  });

  it("scales the arrival to the kit's tempo, so its default is today's 1900ms", () => {
    const style = lookStyle(PUBLISHED.holmes) as Record<string, string>;
    expect(style["--arrive-ms"]).toBe("1900ms");
    expect(blockOf(css, '.page[data-arrive="settle"]')).toContain("calc(var(--arrive-ms) * 15 / 19)");
  });
});

describe("what the page asks of a kit for pictures it cannot yet draw", () => {
  it("leaves a picture initial and headpiece a dropped cap and a rule, and sets plates by the kit's frequency in the markup", () => {
    expect(css).toContain('[data-initial="picture"]');
    expect(css).not.toContain("data-picture-frequency"); // the policy is the page's code (platesHere), not a style
    expect(lookData(PUBLISHED_KITS.holmes)["data-picture-frequency"]).toBe("place");
  });

  it("holds the wash arrival to colours the floor already checks, not a mix the kit's inks were never held to", () => {
    const wash = blockOf(css, '.page[data-arrival="wash"][data-arrive="flood"]');
    expect(wash).toContain("background: var(--leaf)");
    expect(wash).not.toContain("color-mix");
  });
});

describe("the kit's components", () => {
  it("set an ornament as aria-hidden geometry, a number the reader hears in words, and a document by its form and template", () => {
    const html = (el: ReactElement) => renderToStaticMarkup(el);
    const fleuron = html(createElement(kitParts.Ornament, { name: "fleuron" }));
    expect(fleuron).toContain('aria-hidden="true"');
    expect(fleuron).toContain("matrix(-1 0 0 1 48 0)"); // the right leaf is the left's mirror
    expect(html(createElement(kitParts.ChapterNumber, { style: "roman", n: 3, last: true }))).toMatch(/visually-hidden.*Chapter three, the last.*aria-hidden="true">Chapter III, the last/);
    expect(html(createElement(kitParts.ChapterNumber, { style: "word", n: 2, last: false }))).not.toContain("aria-hidden");
    expect(html(createElement(kitParts.SceneBreak, { kind: "asterism" }))).toContain('role="separator"');
    expect(html(createElement(kitParts.CloseMark, { kind: "oval" }))).toBe(""); // the rules and the oval are the page's CSS
    expect(html(createElement(kitParts.Headpiece, { kind: "none" }))).toBe("");
    expect(html(createElement(kitParts.Epigraph, { kind: "none", epigraph: { text: "x" } }))).toBe(""); // set only when the kit asks and the story gives
    expect(html(createElement(kitParts.Epigraph, { kind: "source", epigraph: undefined }))).toBe("");
    expect(html(createElement(kitParts.DocumentLeaf, { form: "letter", template: "boxed", head: "12 March", paragraphs: ["Dear sir,"], signed: "A.P." }))).toMatch(/data-form="letter" data-template="boxed" role="group" aria-label="A letter"/);
  });
});
