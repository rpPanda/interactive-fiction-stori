import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { getPack, listPacks, skillSource } from "@/src/packs";
import { GENERATED_FILE, GENRES_FILE, GLOBALS_FILE, parseSkill, readPacks, renderGenerated, renderGenres, renderGlobals, SKILL_MAX } from "@/src/packs/build";
import { GENRE_BANDS } from "@/src/packs/genres.generated";
import { genresOffered } from "@/lib/catalogue";
import { BANDS, contrast, MIN_CONTRAST } from "@/lib/look";
import { NEW_PEOPLE_SOFT_MAX } from "@/src/botrun/report";
import { GENERATED_PACKS } from "@/src/packs/generated";
import { LookPack } from "@/src/packs/look";
import { GenrePack } from "@/src/packs/schema";
import { LEGACY_PART_COUNT, PART_COUNT } from "@/src/story/planner-long";
import { MYSTERY_ROLES } from "@/tests/golden/old/roles";
import { MYSTERY } from "@/tests/golden/old/playbooks/mystery";
import { LEGACY_LENGTH_CHAPTERS, LENGTH_CHAPTERS, LENGTHS } from "@/src/story/terms";

const mysteryData = () => structuredClone(GENERATED_PACKS.find((p) => p.id === "mystery")!.data) as Record<string, unknown>;

describe("the pack build", () => {
  it("has a committed generated file that is current: run `npm run packs` after changing a pack", async () => {
    const packs = await readPacks();
    expect(packs.map((p) => `${p.kind}/${p.id}@${p.version}`)).toEqual(["genre/mystery@1", "genre/mystery@2", "genre/mystery@3", "genre/romance@2", "genre/romance@3", "author/chronicler@1", "author/comic@1", "author/gothic@1", "author/hardboiled@1", "author/world-voice@1", "look/commonplace@1", "look/field-notes@1", "look/fog-proof@1", "look/inscription@1", "look/plain-proof@1", "look/silhouette@1", "look/woodcut@1", "image/plate-landscape@1", "image/plate-pieces@1"]);
    expect(await readFile(GENERATED_FILE, "utf8")).toBe(renderGenerated(packs));
  });

  it("generates the genres' names and bands the pages read, and prints the bands in globals.css", async () => {
    const packs = await readPacks();
    expect(await readFile(GENRES_FILE, "utf8")).toBe(renderGenres(packs));
    expect(await readFile(GLOBALS_FILE, "utf8")).toBe(renderGlobals(await readFile(GLOBALS_FILE, "utf8"), packs));
    expect(GENRE_BANDS.map((g) => [g.id, g.plural, g.band, g.ink])).toEqual([
      ["mystery", "Mysteries", "#f2b705", "#111111"],
      ["romance", "Romances", "#b3123a", "#ffffff"],
    ]);
    for (const g of GENRE_BANDS) expect(contrast(g.ink, g.band), g.id).toBeGreaterThanOrEqual(MIN_CONTRAST);
    // checkLook's band check reads the packs' bands (adventure, with no pack yet, keeps its own), and a world's page lists the genres built.
    expect(BANDS.romance).toEqual({ band: "#b3123a", ink: "#ffffff" });
    expect(Object.keys(BANDS)).toEqual(["mystery", "romance", "adventure"]);
    expect(genresOffered()).toBe("Mysteries, Romances");
  });

  it("reads a SKILL.md's frontmatter and refuses one without a name or description", () => {
    expect(parseSkill('---\nname: gothic\ndescription: "Load when: a gothic letter."\n---\n\n# Gothic\n')).toEqual({ name: "gothic", description: "Load when: a gothic letter.", body: "# Gothic" });
    expect(() => parseSkill("# no frontmatter")).toThrow(/frontmatter/);
    expect(() => parseSkill("---\nname: gothic\n---\nbody")).toThrow(/description/);
    expect(() => parseSkill("---\nname: gothic\ndescription: x\nmodel: big\n---\nbody")).toThrow(/not a name or description/);
  });

  it("keeps every skill short and says when to load it", () => {
    for (const pack of GENERATED_PACKS) {
      expect(pack.skill.length, pack.id).toBeLessThanOrEqual(SKILL_MAX);
      expect(pack.description, pack.id).toMatch(/^Load when /);
    }
  });
});

describe("the genre skills' Characters section", () => {
  const WORDS: Record<number, string> = { 1: "one", 2: "two" };

  it("is in the latest pack of each genre, in its own words, with the soft number of new people the bot-run report measures, and not in the version stored stories keep", () => {
    for (const [id, soft] of Object.entries(NEW_PEOPLE_SOFT_MAX)) {
      const section = /\n## Characters\n([\s\S]*?)\n## /.exec(getPack("genre", id)!.skill)?.[1];
      expect(section, id).toBeDefined();
      expect(section!.split("\n").length, id).toBeLessThanOrEqual(40);
      for (const part of ["New people:", "Who comes back:", "Who tells it:", "Never:"]) expect(section, `${id} ${part}`).toContain(part);
      expect(section, id).toContain(`At most ${WORDS[soft]} new named ${soft === 1 ? "person" : "people"} in an act`);
    }
    expect(getPack("genre", "mystery", 1)!.skill).not.toContain("## Characters");
    const mystery = getPack("genre", "mystery", 2)!.skill;
    expect(mystery).toContain("The culprit is introduced early and met at least twice");
    expect(getPack("genre", "romance")!.skill).toContain("The rival and the confidant return");
    expect(getPack("genre", "romance")!.skill).toContain("Make a minor, or anyone whose age the book does not give, a romantic party");
  });
});

describe("the pack loader", () => {
  it("finds a pack by kind, id and version, the latest when no version is given", () => {
    const mystery = getPack("genre", "mystery")!;
    expect(mystery).toMatchObject({ kind: "genre", id: "mystery", version: 3, label: "Mystery" });
    expect(mystery.skill).toMatch(/^# Mystery/);
    expect(getPack("genre", "mystery", 3)).toBe(mystery);
    expect(getPack("genre", "mystery", 2)).toMatchObject({ version: 2, label: "Mystery" });
    expect(getPack("genre", "mystery", 1)).toMatchObject({ version: 1, label: "Mystery" });
    expect(getPack("genre", "mystery", 4)).toBeUndefined();
    expect(getPack("genre", "world-voice")).toBeUndefined();
    expect(getPack("author", "world-voice")).toMatchObject({ source: "world", notes: [] });
    expect(listPacks("genre").map((p) => `${p.id}@${p.version}`)).toEqual(["mystery@1", "mystery@2", "mystery@3", "romance@2", "romance@3"]);
    expect(listPacks("author").map((p) => p.id)).toEqual(["chronicler", "comic", "gothic", "hardboiled", "world-voice"]);
    expect(getPack("author", "gothic")).toMatchObject({ source: "pack", cadence: { noDialogueCap: 550 } });
  });

  it("serves packs as skills: the latest version by name, any by id@version, and says which version it loaded", () => {
    const skills = skillSource(["genre", "author"]);
    expect(skills.list()).toEqual([
      ...["chronicler", "comic", "gothic", "hardboiled", "mystery", "romance", "world-voice"].map((name) => ({ name, description: expect.stringMatching(/^Load when /), version: name === "mystery" ? 3 : name === "romance" ? 3 : 1 })),
    ]);
    expect(skills.load("mystery")).toBe(getPack("genre", "mystery")!.skill);
    expect(skills.load("mystery@1")).toBe(getPack("genre", "mystery", 1)!.skill);
    expect(skills.load("mystery@2")).toBe(getPack("genre", "mystery", 2)!.skill);
    expect(skills.load("mystery@3")).toBe(skills.load("mystery"));
    expect(skills.load("mystery@4")).toBeNull();
    expect(skills.load("nothing")).toBeNull();
    expect(skills.version("mystery")).toEqual({ kind: "genre", id: "mystery", version: 3 });
    expect(skills.version("mystery@1")).toEqual({ kind: "genre", id: "mystery", version: 1 });
    expect(skills.version("nothing")).toBeNull();
    expect(skillSource(["author"]).list().map((s) => s.name)).toEqual(["chronicler", "comic", "gothic", "hardboiled", "world-voice"]);
    expect(skillSource(["author"]).load("mystery")).toBeNull();
  });
});

describe("the pack schema", () => {
  it("refuses a misspelt field, a rule about a thread the pack lacks, a stage rule a stage does not allow, and a role no one can fill", () => {
    const data = mysteryData();
    expect(GenrePack.safeParse(data).success).toBe(true);
    expect(GenrePack.safeParse({ ...data, shapes: "x" }).success).toBe(false);
    const darken = (data.toneRules as { darken: unknown[] }).darken;
    const other = { ...(data.toneRules as object), darken: [...darken, { key: "x", when: { kind: "named", thread: "will-they", as: "none" }, shades: 1, why: "x" }] };
    expect(GenrePack.safeParse({ ...data, toneRules: other }).error?.issues[0].message).toMatch(/no kind for/);
    expect(GenrePack.safeParse({ ...data, stageRules: [{ key: "x", stage: "check", does: { kind: "note", text: "x" } }] }).success).toBe(false);
    const roles = (data.roles as Record<string, unknown>[]).map((r, i) => (i === 0 ? { ...r, mustBeInvented: true } : r));
    expect(GenrePack.safeParse({ ...data, roles }).success).toBe(false);
    expect(GenrePack.safeParse({ ...data, wordRanges: { chapter: [1600, 1200], final: [1400, 1800] } }).success).toBe(false);
  });
});

describe("mystery@1 holds what the engine does today", () => {
  const pack = getPack("genre", "mystery", 1)!;

  it("has the roles and scoring of casting.ts", () => {
    expect(pack.roles.map((r) => r.key)).toEqual(MYSTERY_ROLES.map((r) => r.role));
    for (const spec of MYSTERY_ROLES) {
      const role = pack.roles.find((r) => r.key === spec.role)!;
      expect(role.score?.weights, spec.role).toEqual(spec.weights);
      expect(role.sparesLeads, spec.role).toBe(spec.spareLeads ?? false);
      expect(role.adultOnly, spec.role).toBe(spec.romantic);
    }
  });

  it("has the word ranges, cadence and writer's notes of the playbook, and the notes are in the skill", () => {
    expect(pack.wordRanges).toEqual(MYSTERY.prose.words);
    expect(pack.cadence).toEqual({ dialogue: MYSTERY.prose.dialogue, sentenceMean: MYSTERY.prose.sentenceMean, noDialogueCap: MYSTERY.prose.noDialogueCap });
    expect(pack.writerNotes).toEqual([MYSTERY.telling]);
    for (const note of pack.writerNotes) expect(pack.skill).toContain(note);
    expect(pack.threadKinds[0].question).toBe(MYSTERY.question);
  });

  it("holds the playbook text the planners are given, word for word", () => {
    expect(pack.planner.roles).toBe(MYSTERY.roles);
    expect(pack.planner.shapes.short).toBe(MYSTERY.acts);
    expect(pack.planner.choices.short).toBe(MYSTERY.beats);
  });

  it("has the chapters and parts each length was planned with (the pack, version 1, is what stored stories keep; new ones are asked for the counts of terms.ts), and the hope the planner asks for", () => {
    for (const length of LENGTHS) {
      expect(pack.lengths[length].chapters, length).toEqual(LEGACY_LENGTH_CHAPTERS[length]);
      const parts = pack.lengths[length].acts.reduce((n, a) => ({ min: n.min + a.count.min, max: n.max + a.count.max, target: n.target + a.count.target }), { min: 0, max: 0, target: 0 });
      expect(parts, length).toEqual(length === "short" ? { min: 3, max: 3, target: 3 } : LEGACY_PART_COUNT[length]);
    }
    expect(pack.hope).toEqual({ routes: 3, openings: 2 });
  });
});

describe("mystery@3 carries the notes the writer and the whole-chapter editor read", () => {
  const pack = getPack("genre", "mystery", 3)!;

  it("has the writer's notes in its skill, the editor's faults, and the Characters section the showrunner reads", () => {
    for (const note of pack.writerNotes) expect(pack.skill).toContain(note);
    expect(pack.editorNotes.length).toBeGreaterThan(0);
    expect(pack.skill).toMatch(/\n## Characters\n/);
  });

  it("keeps the shared one-call prose constraints in both current genres, not released packs", () => {
    const notes = [
      "A loss must threaten something the reader feels; show why it cannot simply be redone.",
      "Keep times and durations consistent; track people and objects where the previous scene left them until an on-page move or return.",
      "Keep source-world names, titles, forms of address and relationships exact.",
      "Make voices distinct enough that dialogue cannot swap speakers. Vary images and sentence shapes: avoid repeated motifs, images, comparison patterns and neat antitheses. Stop at the landed point, without restating it.",
    ];
    for (const id of ["mystery", "romance"]) {
      const current = getPack("genre", id, 3)!;
      const released = getPack("genre", id, 2)!;
      for (const note of notes) {
        expect(current.writerNotes, `${id}@3`).toContain(note);
        expect(released.writerNotes, `${id}@2`).not.toContain(note);
      }
    }
  });
});

describe("romance", () => {
  const pack = getPack("genre", "romance")!;

  it("is a genre of its own: will-they threads, four roles of which the romantic ones are adults', and the crimson band", () => {
    expect(pack).toMatchObject({ label: "Romance", noun: "romance", band: { color: "#b3123a", ink: "#ffffff" } });
    expect(pack.threadKinds.map((k) => k.key)).toEqual(["will-they"]);
    expect(pack.roles.map((r) => [r.key, r.adultOnly])).toEqual([["love-interest", true], ["rival", true], ["obstacle", false], ["confidant", false]]);
    expect(pack.skill).toMatch(/^# Romance/);
    for (const note of [...pack.writerNotes, ...pack.borderline]) expect(pack.skill).toContain(note);
  });

  it("reads how the two stand by their words, on the ladders, never by numbers", () => {
    const standings = JSON.stringify([pack.toneRules, pack.offerRules, pack.stageRules]);
    expect(standings).toContain('"kind":"standing"');
    expect(standings).not.toMatch(/\d+(\.\d+)?\s*points|score/i);
  });

  it("has the chapters and parts the engine asks of each length", () => {
    for (const length of LENGTHS) expect(pack.lengths[length].chapters, length).toEqual(LENGTH_CHAPTERS[length]);
    expect(pack.hope).toEqual({ routes: 3, openings: 2 });
  });

  it("is planned directly, where the mystery is planned as a whodunit", () => {
    expect(pack.threadKinds.every((k) => k.outcomes)).toBe(true);
    expect(getPack("genre", "mystery", 1)!.threadKinds.some((k) => k.outcomes)).toBe(false);
  });

  it("refuses a standing rule about a role it does not have", () => {
    const data = structuredClone(GENERATED_PACKS.find((p) => p.id === "romance")!.data) as { stageRules: { when: { a: string } }[] };
    expect(GenrePack.safeParse(data).success).toBe(true);
    data.stageRules[0].when.a = "stranger";
    expect(GenrePack.safeParse(data).error?.issues[0].message).toMatch(/names "stranger", which is neither "protagonist" nor a role of the pack/);
  });
});

describe("look and image packs", () => {
  it("hold the two published looks, the five house kits and today's plate style, each with its prose", () => {
    expect(listPacks("look").map((p) => [p.id, p.kit.name])).toEqual([
      ["commonplace", "Commonplace"],
      ["field-notes", "Field notes"],
      ["fog-proof", "Fog proof"],
      ["inscription", "Inscription"],
      ["plain-proof", "Plain proof"],
      ["silhouette", "Silhouette"],
      ["woodcut", "Woodcut"],
    ]);
    expect(listPacks("image").map((p) => [p.id, p.model, p.size, p.quality])).toEqual([["plate-landscape", "gpt-image-2.5-flare", "1536x1024", "medium"], ["plate-pieces", "gpt-image-2.5-flare", "1536x1024", "medium"]]);
    for (const look of listPacks("look")) expect(getPack("image", look.kit.pictures.style), look.id).toBeDefined();
    expect(getPack("look", "fog-proof")!.skill).toMatch(/^# Fog proof/);
    expect(skillSource(["look", "image"]).list().map((s) => s.name)).toEqual(["commonplace", "field-notes", "fog-proof", "inscription", "plain-proof", "plate-landscape", "plate-pieces", "silhouette", "woodcut"]);
  });

  it("lets the default style and plate-pieces draw a chapter's memory picture, and the default style no other kind", () => {
    expect(getPack("image", "plate-landscape")!.kinds).toEqual(["place", "memory"]);
    expect(getPack("image", "plate-pieces")!.kinds).toContain("memory");
  });

  it("refuses a look pack whose kit breaks the floor, naming the field", () => {
    const pack = structuredClone(GENERATED_PACKS.find((p) => p.id === "fog-proof")!.data) as Record<string, unknown>;
    expect(LookPack.safeParse(pack).success).toBe(true);
    const kit = pack.kit as { colors: { ink: string; ground: string } };
    const broken = LookPack.safeParse({ ...pack, kit: { ...kit, colors: { ...kit.colors, ink: kit.colors.ground } } });
    expect(broken.error?.issues.map((i) => i.path.join("."))).toContain("kit.colors.ink");
    const dark = LookPack.safeParse({
      ...pack,
      kit: {
        ...kit,
        colors: { ground: "#171a1d", leaf: "#292e33", ink: "#f3efe8", ink2: "#c4cbd1", hair: "#535b63" },
      },
    });
    expect(dark.error?.issues.map((i) => i.path.join("."))).toContain("kit.colors.ground");
  });
});

describe("the genre packs of version 2 carry the chapters and acts new stories have", () => {
  const strip = (pack: unknown) => {
    const { planner, ...rest } = pack as Record<string, unknown> & { planner: Record<string, unknown> };
    for (const own of ["version", "lengths", "skill", "description"]) delete rest[own];
    const { shapes, choices, rules, ...otherPlanner } = planner as { shapes: Record<string, string>; choices: Record<string, string>; rules?: string[] } & Record<string, unknown>;
    // The planner's rules are compared but for the standings rule, which romance@2 words again (below): a standing no action sets does not hold.
    return { rest, planner: otherPlanner, rules: rules?.filter((r) => !r.startsWith("- standings:")), long: { shapes: shapes.long, choices: choices.long } };
  };

  for (const id of ["mystery"]) {
    it(`${id}@2 is ${id}@1 with the chapters of 4, 7 and 12, a medium story of two or three acts and a novel of four or five, and a short story planned for four chapters`, () => {
      const [one, two] = [getPack("genre", id, 1)!, getPack("genre", id, 2)!];
      expect(two.version).toBe(2);
      for (const length of LENGTHS) {
        expect(two.lengths[length].chapters, length).toEqual(LENGTH_CHAPTERS[length]);
        const parts = two.lengths[length].acts.reduce((n, a) => ({ min: n.min + a.count.min, max: n.max + a.count.max, target: n.target + a.count.target }), { min: 0, max: 0, target: 0 });
        expect(parts, length).toEqual(length === "short" ? { min: 3, max: 3, target: 3 } : PART_COUNT[length]);
      }
      expect(PART_COUNT).toEqual({ medium: { min: 2, max: 3, target: 3 }, novel: { min: 4, max: 5, target: 4 } });
      // Everything else is version 1's, the pacing of chapters in scenes (words and scenes of a chapter) included; only the short story's playbook text is written again, for four chapters.
      expect(strip(two)).toEqual(strip(one));
      expect(two.pacing).toEqual(one.pacing);
      expect(two.pacing.short.scenes).toBeDefined();
      expect(two.planner.choices.short).toContain("After chapters 1 and 2");
      expect(two.planner.choices.short).toContain("After chapter 3, offer the reckoning");
      expect(one.planner.choices.short).toContain("After chapter 2, offer the reckoning");
    });
  }
});
