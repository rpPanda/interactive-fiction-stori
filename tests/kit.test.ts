import { createHash, randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { checkKit, checkKitForSave, checkLookForSave, directorMay, kitAssets, kitFromLook, KitSchema, kitOf, kitTexts, lookOfKit, LookOrKit, VARIABLES, type Kit } from "@/lib/kit";
import { kitData, kitWords } from "@/lib/kit-style";
import {
  ARRIVALS,
  ARRIVAL_MS,
  ASSET_BUDGET_BYTES,
  ASSET_BYTES,
  DEFAULT_GROUPS,
  GROUP_SHAPES,
  MAX_FONT_FILES,
  MAX_MOTION_MS,
  ORNAMENT_MAX_BYTES,
  REDUCED_FADE_MS,
  REDUCED_FORM,
  REDUCED_SETTLE_MS,
  REVEALS,
  TEMPOS,
  TEXTURE_MAX_BYTES,
  WORD_MAX,
  WORD_SUGGESTIONS,
  forbiddenWord,
  motionMs,
} from "@/lib/kit-vocab";
import { checkLook, CONTRAST_PAIRS, contrast, FONTS, lookFontFiles, lookStyle, LookSchema, MIN_CONTRAST } from "@/lib/look";
import { PUBLISHED, PUBLISHED_KITS } from "@/lib/published-looks";
import { apply, applyNew, emptyWorld, replay } from "@/src/world/reducer";

const holmes = () => structuredClone(PUBLISHED_KITS.holmes);

/** A copy of the kit with one variable, named by its path, set to a value. */
function withValue(kit: Kit, at: string, value: unknown): Kit {
  const copy = structuredClone(kit) as Record<string, unknown>;
  const keys = at.split(".");
  const last = keys.pop()!;
  const parent = keys.reduce((o, k) => o[k] as Record<string, unknown>, copy);
  parent[last] = value;
  return copy as Kit;
}

const fields = (input: unknown) => checkKit(input).problems.map((p) => p.field);

/** The path of every string a schema holds that is not a closed list, with its maximum length (null when it has none). */
function freeStrings(schema: z.ZodType, at = ""): [string, number | null][] {
  if (schema instanceof z.ZodObject) return Object.entries(schema.shape).flatMap(([k, s]) => freeStrings(s as z.ZodType, at ? `${at}.${k}` : k));
  if (schema instanceof z.ZodOptional || schema instanceof z.ZodDefault) return freeStrings(schema.unwrap() as z.ZodType, at);
  if (schema instanceof z.ZodRecord) return [...freeStrings(schema.keyType as z.ZodType, `${at}.*`), ...freeStrings(schema.valueType as z.ZodType, `${at}.*`)];
  if (schema instanceof z.ZodUnion) return schema.options.flatMap((o) => freeStrings(o as z.ZodType, at));
  if (schema instanceof z.ZodArray) return freeStrings(schema.element as z.ZodType, `${at}[]`);
  if (schema instanceof z.ZodString) return [[at, schema.maxLength]];
  return [];
}

describe("the kit's vocabulary", () => {
  it("has a variable for each field of the plan's ten groups, each at a default that passes its own schema", () => {
    expect(Object.keys(GROUP_SHAPES)).toHaveLength(10);
    const own = ["pictures.style"]; // names a model and its price: the house's, never the director's
    const fieldsOf = Object.entries(DEFAULT_GROUPS).flatMap(([g, values]) => Object.keys(values).map((k) => `${g}.${k}`));
    const registered = VARIABLES.map((v) => v.path).filter((p) => fieldsOf.includes(p));
    expect(registered.sort()).toEqual(fieldsOf.filter((f) => !own.includes(f)).sort());
    expect(new Set(VARIABLES.map((v) => v.group))).toEqual(new Set(Object.keys(GROUP_SHAPES)));
    for (const v of VARIABLES) {
      const [group, key] = v.path.split(".");
      if (!(group in DEFAULT_GROUPS) || !(key in (DEFAULT_GROUPS as Record<string, object>)[group])) continue;
      const value = ((DEFAULT_GROUPS as Record<string, Record<string, unknown>>)[group])[key];
      expect(v.schema.safeParse(value).success, v.path).toBe(true);
    }
  });

  it("holds no free css or html: the kit is strict, and every string is bounded or one of a closed set", () => {
    expect(checkKit({ ...holmes(), css: "body{}" }).kit).toBeNull();
    expect(checkKit(withValue(holmes(), "paper", { ...holmes().paper, style: "x" })).kit).toBeNull();
    expect(checkKit({ ...holmes(), words: { ...holmes().words, journal: "<b>Journal</b>" } }).kit).toBeNull();
    // Every string field of the kit, so that adding one means reading this list. A colour is #rrggbb and a face is one of
    // the curated list (checkKit); every other string has a length cap.
    const strings = freeStrings(KitSchema);
    const unbounded = ["colors.ground", "colors.leaf", "colors.ink", "colors.ink2", "colors.hair", "night.colors.ground", "night.colors.leaf", "night.colors.ink", "night.colors.ink2", "night.colors.hair", "cover.color", "cover.foil", "heading.family", "body.family"];
    expect(strings.filter(([, max]) => max === null).map(([p]) => p).sort()).toEqual(unbounded.sort());
    expect(strings.filter(([, max]) => max !== null).map(([p]) => p).sort()).toEqual(["name", "plate.direction", "pictures.style", "words.journal", "words.continue", "words.end", "cover.invitation", "cover.stamps.emblem.of", "cover.stamps.companion.of", "locks.*", "locks.*.open[]"].sort());
    expect(fields(withValue(holmes(), "heading.family", 'Zilla Slab"; background: url(//e.example)'))).toContain("heading.family");
    expect(fields(withValue(holmes(), "colors.ink", "red; x: y"))).toContain("colors.ink");
    expect(fields({ ...holmes(), cover: { color: "red; x: y", motif: "fans" } })).toContain("cover.color");
  });
});

describe("checkKit", () => {
  it("passes the two published kits, which hold today's page: every new variable at its default, every lock fixed", () => {
    for (const kit of Object.values(PUBLISHED_KITS)) {
      expect(checkKit(kit).problems).toEqual([]);
      expect(checkKitForSave(kit).problems).toEqual([]);
      expect(KitSchema.parse(kit)).toEqual(kit);
      expect({ paper: kit.paper, type: kit.type, openings: kit.openings, breaks: kit.breaks, choices: kit.choices, documents: kit.documents, motion: kit.motion, pictures: kit.pictures, words: kit.words, marginalia: kit.marginalia }).toEqual(DEFAULT_GROUPS);
      expect(kit.locks).toEqual({});
    }
  });

  it("refuses a value outside the closed list or the range of any variable, naming it", () => {
    for (const v of VARIABLES) {
      const bad: unknown[] = v.kind === "choice" ? ["not-a-value"] : v.kind === "range" ? [v.max + 1, v.min - 1].filter(Number.isFinite) : ["x".repeat(v.max + 1), "<b>x</b>", "Your score"];
      for (const value of bad) expect(fields(withValue(holmes(), v.path, value)), `${v.path} = ${String(value)}`).toContain(v.path);
    }
  });

  it("holds the readability floor at night as in the day, band ink included", () => {
    for (const kit of Object.values(PUBLISHED_KITS)) {
      expect(kit.night).toBeDefined();
      for (const mode of [kit.colors, kit.night!.colors]) {
        for (const p of CONTRAST_PAIRS) expect(contrast(mode[p.fg], mode[p.bg]), p.label).toBeGreaterThanOrEqual(MIN_CONTRAST);
      }
    }
    const kit = holmes();
    const faint = { ...kit.night!.colors, ink2: kit.night!.colors.leaf };
    expect(fields({ ...kit, night: { ...kit.night!, colors: faint } })).toContain("night.colors.ink2");
    expect(fields({ ...kit, colors: { ...kit.colors, ink: kit.colors.ground } })).toContain("colors.ink");
    expect(checkKit({ ...kit, night: undefined }).problems).toEqual([]);
  });

  it("takes fonts from the curated list in weights they have, in at most three files on first load", () => {
    for (const kit of Object.values(PUBLISHED_KITS)) expect(lookFontFiles(kit).length).toBeLessThanOrEqual(MAX_FONT_FILES);
    expect(fields(withValue(holmes(), "heading.family", "Comic Sans"))).toContain("heading.family");
    expect(fields(withValue(holmes(), "heading.weight", 800))).toContain("heading.weight");
    expect(fields(withValue(holmes(), "body.family", "Zilla Slab"))).toContain("body.family");
  });

  it("records each served font's upstream licence, text, file size and hash, and points repeated faces at one URL", () => {
    expect(FONTS).toHaveLength(42);
    const css = readFileSync("lib/font-faces.css", "utf8").split("\n");
    for (const font of FONTS) {
      if (!font.licence) {
        expect(font.ownerException, font.family).toBeTruthy();
        continue;
      }
      expect(font.licence).toMatch(/^(OFL-1\.1|Apache-2\.0)$/);
      expect(font.licenceSource).toContain("github.com/google/fonts/tree/main/");
      const licence = readFileSync(path.join("public", font.licenceFile!.slice(1)), "utf8");
      expect(licence).toContain(font.licence === "OFL-1.1" ? "SIL OPEN FONT LICENSE Version 1.1" : "Apache License");

      const folder = path.dirname(font.faces[0].file.slice(1));
      const canonicalByHash = new Map<string, string>();
      for (const face of font.faces) {
        const filename = `${face.weight}${face.italic ? "i" : ""}.woff2`;
        const original = readFileSync(path.join("public", folder, filename));
        const canonical = readFileSync(path.join("public", face.file.slice(1)));
        const hash = createHash("sha256").update(original).digest("hex");
        expect(face.bytes, `${font.family} ${filename}`).toBe(original.length);
        expect(face.sha256, `${font.family} ${filename}`).toBe(hash);
        expect(canonical).toEqual(original);
        if (canonicalByHash.has(hash)) expect(face.file).toBe(canonicalByHash.get(hash));
        else canonicalByHash.set(hash, face.file);
        const rule = css.find((line) =>
          line.includes(`font-family:"${font.family}"`) &&
          line.includes(`font-style:${face.italic ? "italic" : "normal"}`) &&
          line.includes(`font-weight:${face.weight};`),
        );
        expect(rule).toContain(`src:url(${face.file})`);
      }
    }
  });

  it("adds save-only font retirement and light-polarity rules without changing the floor for stored kits", () => {
    const kit = holmes();
    const darkDay = {
      ...kit,
      colors: { ground: "#171a1d", leaf: "#292e33", ink: "#f3efe8", ink2: "#c4cbd1", hair: "#535b63" },
    };
    expect(checkKit(darkDay).problems).toEqual([]);
    expect(checkKitForSave(darkDay).problems).toContainEqual({
      field: "colors.ground",
      message: "By day, the page must be lighter than its ink.",
    });
    expect(checkLookForSave(lookOfKit(darkDay)).problems).toContainEqual({
      field: "colors.ground",
      message: "By day, the page must be lighter than its ink.",
    });

    const invertedNight = {
      ...kit,
      night: {
        ...kit.night!,
        colors: { ground: "#f4efe4", leaf: "#ebe3d2", ink: "#1f1b16", ink2: "#4a4036", hair: "#cfc6b4" },
      },
    };
    expect(checkKit(invertedNight).problems).toEqual([]);
    expect(checkKitForSave(invertedNight).problems.map((problem) => problem.field)).toContain("night.colors.ground");

    const body = FONTS.find((font) => font.family === kit.body.family)!;
    const wasRetired = body.retired;
    body.retired = true;
    try {
      expect(checkKit(kit).problems).toEqual([]);
      expect(checkKitForSave(kit).problems).toContainEqual({
        field: "body.family",
        message: `${body.family} has been retired and cannot be saved in a new kit.`,
      });
      expect(lookFontFiles(kit)).toContain(body.faces.find((face) => face.weight === 400 && !face.italic)!.file);
    } finally {
      body.retired = wasRetired;
    }
  });

  it("preloads each font URL once, including Merriweather used as both heading and body", () => {
    const kit = holmes();
    const merriweather = {
      ...kit,
      heading: { ...kit.heading, family: "Merriweather", weight: 700 },
      body: { ...kit.body, family: "Merriweather" },
    };
    const files = lookFontFiles(merriweather);
    expect(files).toEqual(["/fonts/merriweather/400.woff2", "/fonts/merriweather/400i.woff2"]);
    expect(checkKitForSave(merriweather).problems).toEqual([]);
  });

  it("bounds motion at every tempo and gives every value a reduced-motion form", () => {
    for (const arrival of ARRIVALS) {
      for (const reveal of REVEALS) {
        for (const tempo of TEMPOS) {
          const ms = motionMs({ arrival, reveal, tempo });
          for (const [key, value] of Object.entries(ms)) expect(value, `${arrival} ${reveal} ${tempo} ${key}`).toBeLessThanOrEqual(MAX_MOTION_MS);
          expect(checkKit(withValue(withValue(withValue(holmes(), "motion.arrival", arrival), "motion.reveal", reveal), "motion.tempo", tempo)).problems).toEqual([]);
        }
      }
    }
    for (const arrival of ARRIVALS) expect(["fade", "none"]).toContain(REDUCED_FORM.arrival[arrival]);
    for (const reveal of REVEALS) expect(REDUCED_FORM.reveal[reveal]).toBe("fade");
    expect(REDUCED_FADE_MS).toBeLessThanOrEqual(REDUCED_SETTLE_MS);
    expect(REDUCED_SETTLE_MS).toBeLessThanOrEqual(450);
    // A value that ran too long would be refused.
    const flood = ARRIVAL_MS.flood;
    ARRIVAL_MS.flood = MAX_MOTION_MS + 1;
    try {
      expect(fields(holmes())).toContain("motion.arrival");
    } finally {
      ARRIVAL_MS.flood = flood;
    }
  });

  it("keeps textures and ornaments within their byte caps and the kit's asset budget", () => {
    for (const [id, bytes] of Object.entries(ASSET_BYTES)) expect(bytes, id).toBeLessThanOrEqual(id.startsWith("texture:") ? TEXTURE_MAX_BYTES : ORNAMENT_MAX_BYTES);
    expect(kitAssets(holmes())).toEqual([]);
    const plain = withValue(withValue(holmes(), "paper.texture", "laid"), "breaks.scene", "fleuron");
    expect(kitAssets(plain).map((a) => a.id)).toEqual(["texture:laid", "ornament:fleuron"]);
    expect(checkKit(plain).problems).toEqual([]);
    const heavy = [["paper.texture", "foxing"], ["breaks.scene", "fleuron"], ["breaks.close", "asterism"], ["openings.headpiece", "ornament"], ["openings.number", "ornamental"], ["choices.mark", "seal"]].reduce((k, [p, v]) => withValue(k, p, v), holmes());
    expect(kitAssets(heavy).reduce((n, a) => n + a.bytes, 0)).toBeGreaterThan(ASSET_BUDGET_BYTES);
    expect(fields(heavy)).toContain("paper.texture");
  });

  it("keeps the page's words short, plain and free of any score, risk or verdict", () => {
    for (const list of Object.values(WORD_SUGGESTIONS)) for (const word of list) expect(z.string().max(WORD_MAX).safeParse(word).success && forbiddenWord(word) === null, word).toBe(true);
    for (const word of ["Your score", "Risks ahead", "Verdict", "You lost", "Progress"]) expect(fields(withValue(holmes(), "words.end", word)), word).toContain("words.end");
    for (const word of ["Casebook", "Turn the page", "Finis"]) expect(fields(withValue(holmes(), "words.continue", word)), word).toEqual([]);
    expect(fields(withValue(holmes(), "words.journal", "https://x.example/?a=1&b={c}"))).toContain("words.journal");
    expect(kitWords(holmes())).toEqual({ journal: "Journal", continue: "Continue", end: "The end.", runningHead: "title" });
  });

  it("names a lock that opens something outside its vocabulary, and lets the director move only what is open, within its range", () => {
    const kit: Kit = {
      ...holmes(),
      locks: { "motion.tempo": { open: ["measured", "brisk"] }, "paper.vignette": { open: [0, 0.4] }, "words.continue": { open: ["Continue", "Read on"] } },
    };
    expect(checkKit(kit).problems).toEqual([]);
    expect(directorMay(kit, "motion.tempo", "brisk")).toBe(true);
    expect(directorMay(kit, "motion.tempo", "slow")).toBe(false); // not in the author's subset
    expect(directorMay(kit, "paper.vignette", 0.3)).toBe(true);
    expect(directorMay(kit, "paper.vignette", 0.6)).toBe(false); // outside the author's range
    expect(directorMay(kit, "words.continue", "Read on")).toBe(true);
    expect(directorMay(kit, "words.continue", "Your score")).toBe(false);
    expect(directorMay(kit, "paper.texture", "laid")).toBe(false); // fixed: no lock at all
    const problems = (locks: Kit["locks"]) => fields({ ...kit, locks });
    expect(problems({ "paper.nonsense": "fixed" })).toEqual(["locks.paper.nonsense"]);
    expect(problems({ "pictures.style": { open: ["a", "b"] } })).toEqual(["locks.pictures.style"]);
    expect(problems({ "motion.tempo": { open: ["measured", "frantic"] } })).toEqual(["locks.motion.tempo"]);
    expect(problems({ "motion.tempo": { open: ["slow", "brisk"] } })).toEqual(["locks.motion.tempo"]); // the kit's own value left out
    expect(problems({ "paper.vignette": { open: [0, 3] } })).toEqual(["locks.paper.vignette"]);
    expect(problems({ "paper.vignette": { open: [0.5, 0.2] } })).toEqual(["locks.paper.vignette"]);
    expect(problems({ "words.continue": { open: ["Continue", "Your score"] } })).toEqual(["locks.words.continue"]);
  });
});

describe("old looks", () => {
  const drafted = readdirSync("lib/look-drafts")
    .filter((f) => f !== "sources.json")
    .flatMap((f) => (JSON.parse(readFileSync(path.join("lib/look-drafts", f), "utf8")) as { candidates: { look: unknown }[] }).candidates.map((c) => c.look));

  it("become kits with every variable at its default, unchanged by the conversion, and pass checkKit when they passed checkLook", () => {
    const looks = [...Object.values(PUBLISHED), ...drafted.map((d) => checkLook(d).look!)];
    expect(drafted.length).toBeGreaterThan(0);
    for (const look of looks) {
      const before = structuredClone(look);
      const kit = kitFromLook(look);
      expect(look).toEqual(before); // pure
      expect(lookOfKit(kit)).toEqual(look);
      expect(kit).toMatchObject({ kit: 1, ...DEFAULT_GROUPS, locks: {} });
      expect(kit.night).toBeUndefined();
      expect(checkKit(kit).problems).toEqual(checkLook(look).problems);
      expect(kitOf(look)).toEqual(kit);
      expect(kitOf(kit)).toEqual(kit);
      expect(LookOrKit.parse(look)).toEqual(look); // a stored look.set replays unchanged
    }
    expect(kitFromLook(PUBLISHED.holmes).words).not.toBe(kitFromLook(PUBLISHED.holmes).words);
  });

  it("keep the kit whole when it is stored, and never read a bad kit as a plain look", () => {
    const kit = holmes();
    expect(LookOrKit.parse(kit)).toEqual(kit);
    expect(LookOrKit.safeParse({ ...kit, motion: { ...kit.motion, tempo: "frantic" } }).success).toBe(false);
    expect(kitOf({ ...kit, motion: { ...kit.motion, tempo: "frantic" } })).toBeNull();
    expect(checkLook(kit)).toEqual({ look: lookOfKit(kit), problems: [] }); // whatever reads a look reads a kit
    expect(LookSchema.parse(kit)).toEqual(lookOfKit(kit));
  });
});

describe("the variables the page reads", () => {
  it("are today's for a look with no kit, and the kit's when it has one", () => {
    const look = PUBLISHED.holmes;
    const kit = holmes();
    const old = lookStyle(look) as Record<string, string>;
    expect(old).toMatchObject({ "--ground": "#dde1d6", "--measure": "32em", "--plate-blend": "multiply", "--head-weight": "700" });
    expect(lookStyle(kit)).toEqual({ ...old, "--night-ground": "#141b26", "--night-leaf": "#1d2633", "--night-ink": "#dde1d6", "--night-ink-2": "#a9b4b8", "--night-rule": "#dde1d6", "--night-hair": "#34414f", "--night-plate-blend": "normal" });
    expect(old).toMatchObject({ "--vignette": "0", "--margin-scale": "1", "--initial-lines": "3", "--arrive-ms": "1900ms", "--reveal-ms": "700ms", "--rise-ms": "900ms", "--reduced-ms": "300ms", "--settle-reduced-ms": "450ms" });
    expect(kitData(look)).toEqual(kitData(kitFromLook(look)));
    expect(kitData(look)).toMatchObject({ "data-texture": "none", "data-paragraph": "spaced", "data-choice-mark": "ledger", "data-close-mark": "double-rule", "data-arrival": "flood", "data-night": "none" });
    expect(kitData(kit)["data-night"]).toBe("available");
    const set = withValue(withValue(withValue(kit, "choices.mark", "seal"), "paper.vignette", 0.5), "motion.tempo", "brisk");
    expect(kitData(set)["data-choice-mark"]).toBe("seal");
    expect(lookStyle(set)).toMatchObject({ "--vignette": "0.5", "--reveal-ms": "490ms", "--arrive-ms": "1330ms" });
  });
});

describe("look.set", () => {
  const at = { id: randomUUID(), seq: 1, layer: "curator" as const, actor: "t", proposalId: null };
  const set = (look: Kit | typeof PUBLISHED.holmes) => apply(emptyWorld(), { ...at, body: { kind: "look.set", look, source: "published" } });

  it("checks a kit with checkKit and an old look with checkLook, and records either as given", () => {
    const kit = holmes();
    expect(set(kit).look.look?.look).toEqual(kit);
    expect(set(PUBLISHED.holmes).look.look?.look).toEqual(PUBLISHED.holmes);
    const dim = { ...kit.night!, colors: { ...kit.night!.colors, ink: kit.night!.colors.ground } };
    expect(() => set({ ...kit, night: dim })).toThrow(/At night: ink on the page/);
    expect(() => set(withValue(kit, "words.end", "Finis, your score"))).toThrow(/score/);
    expect(() => set({ ...PUBLISHED.holmes, colors: { ...PUBLISHED.holmes.colors, ink: PUBLISHED.holmes.colors.ground } })).toThrow(/fails its checks/);
    expect(kitTexts(kit)).toContain("Journal");
  });

  it("uses the new save floor for live kit operations, while old kit.set entries still replay", () => {
    const base = holmes();
    const dark = {
      ...base,
      colors: { ground: "#171a1d", leaf: "#292e33", ink: "#f3efe8", ink2: "#c4cbd1", hair: "#535b63" },
    };
    const operation = { ...at, body: { kind: "kit.set" as const, kit: dark, source: "by hand" } };

    expect(checkKit(dark).problems).toEqual([]);
    expect(() => applyNew(emptyWorld(), operation)).toThrow(/By day, the page must be lighter than its ink/);
    expect(replay([operation]).look.look?.look).toEqual(dark);

    const oldState = apply(emptyWorld(), operation);
    expect(() =>
      applyNew(oldState, {
        ...at,
        id: randomUUID(),
        seq: 2,
        body: { kind: "kit.lock", path: "motion.tempo", lock: { open: ["slow", "brisk"] } },
      }),
    ).toThrow(/By day, the page must be lighter than its ink/);
  });
});
