import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { checkKitForSave } from "@/lib/kit";
import { BANDS, checkLook, fontByFamily, lookFontFiles } from "@/lib/look";
import { PLATE_FORMAT, PLATE_SIZE, plateRules } from "@/lib/plate-prompt";
import { PACK_CHOICES } from "@/app/worlds/controls-data";
import { houseKits, HOUSE_PACK_IDS, PUBLISHED, PUBLISHED_KITS } from "@/lib/published-looks";
import { settleCandidates } from "@/src/looks/draft";
import { draftPrompt, repairPrompt, type Candidate } from "@/src/looks/prompt";
import { candidateOf, holmesKit } from "./kit-author-fixture";

const good: Candidate = candidateOf(holmesKit(), "Proof");
const faint: Candidate = { ...good, name: "Faint", colors: { ...good.colors, ink2: "#b0a590" } };
const heavy: Candidate = { ...good, name: "Heavy", heading: { ...good.heading, weight: 900 } };

describe("drafted looks", () => {
  it("keeps passing candidates, repairs a failing one once, and drops it if the repair still fails", async () => {
    const repair = vi.fn(async (c: Candidate, problems: string[]) => {
      expect(problems.length).toBeGreaterThan(0);
      return c.name === "Faint" ? { ...c, colors: { ...c.colors, ink2: "#3f4a55" } } : { ...c, heading: { ...c.heading, weight: 800 } };
    });
    const { kept, dropped } = await settleCandidates([good, faint, heavy], repair);
    expect(repair).toHaveBeenCalledTimes(2);
    expect(kept.map((k) => [k.look.name, k.repaired])).toEqual([
      ["Proof", false],
      ["Faint", true],
    ]);
    expect(dropped).toEqual([{ name: "Heavy", problems: [expect.stringMatching(/heading\.weight: Zilla Slab has no weight 800/)] }]);
  });

  it("repairs a new draft that passes the old floor but has a dark day page", async () => {
    const dark: Candidate = {
      ...good,
      name: "Dark page",
      colors: { ...good.colors, ground: "#171a1d", leaf: "#292e33", ink: "#f3efe8", ink2: "#c4cbd1", hair: "#535b63" },
    };
    const repair = vi.fn(async (candidate: Candidate) => ({ ...candidate, colors: good.colors }));

    const { kept, dropped } = await settleCandidates([dark], repair);

    expect(repair).toHaveBeenCalledOnce();
    expect(kept).toMatchObject([{ look: { name: "Dark page", colors: { ground: good.colors.ground } }, repaired: true }]);
    expect(dropped).toEqual([]);
  });

  it("never reads back a stored candidate that breaks the floor", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "look-drafts-"));
    vi.spyOn(process, "cwd").mockReturnValue(dir);
    vi.resetModules();
    const { readLookDrafts, writeLookDrafts } = await import("@/src/looks/store");
    const file = { world: "austen", builderWorldId: "w", runId: "r", drafted: "2026-12-09T00:00:00Z", steer: null, costUsd: 0, dropped: [] };
    await writeLookDrafts("austen", { ...file, candidates: [{ look: PUBLISHED.austen, rationale: "Ok.", repaired: false }] });
    expect((await readLookDrafts("austen"))?.candidates).toHaveLength(1);

    const broken = { ...PUBLISHED.austen, colors: { ...PUBLISHED.austen.colors, ink: "#e0d0c8" } };
    writeFileSync(path.join(dir, "lib", "look-drafts", "austen.json"), JSON.stringify({ ...file, candidates: [{ look: broken, rationale: "No.", repaired: false }] }));
    expect((await readLookDrafts("austen"))?.candidates).toEqual([]);
    expect(await readLookDrafts("holmes")).toBeNull();
    vi.restoreAllMocks();
  });
});

describe("the readability floor", () => {
  it("holds band ink on each genre band, and the bands are the ones globals.css prints", () => {
    const css = readFileSync("app/globals.css", "utf8");
    for (const [genre, { band, ink }] of Object.entries(BANDS)) {
      expect(css).toContain(`--${genre}: ${band};`);
      expect(css).toContain(`--${genre}-ink: ${ink};`);
    }
    for (const look of Object.values(PUBLISHED)) expect(checkLook(look).problems).toEqual([]);
  });

  it("reads the published looks from the look packs, as the owner chose them", () => {
    expect(Object.keys(PUBLISHED)).toEqual(["holmes", "austen"]);
    expect(PUBLISHED.holmes).toMatchObject({ name: "Fog proof", colors: { ground: "#dde1d6", leaf: "#cdd3c6", ink: "#18212e", ink2: "#3f4a55", hair: "#b4bcaf" }, heading: { family: "Zilla Slab", weight: 700, tracking: -0.015 }, body: { family: "Literata", size: 1.1875, leading: 1.62, measure: 32 }, marks: { choice: "ledger", close: "double-rule", plateFrame: "ruled" } });
    expect(PUBLISHED.austen).toMatchObject({ name: "Silhouette", colors: { ground: "#e9d3cc", leaf: "#dfc2b9", ink: "#1c1316", ink2: "#5b4247", hair: "#cfaea6" }, heading: { family: "Gilda Display", weight: 400, tracking: 0 }, body: { family: "EB Garamond", size: 1.25, leading: 1.62, measure: 26 }, marks: { choice: "cameo", close: "oval", plateFrame: "bare" } });
    expect(Object.keys(PUBLISHED.holmes)).toEqual(["name", "colors", "heading", "body", "marks", "plate"]);
    expect(PUBLISHED_KITS.holmes.night).toBeDefined();
    expect(PUBLISHED_KITS.austen.night).toBeDefined();
  });

  it("preloads the body face in roman and italic 400, with the heading's file", () => {
    const files = lookFontFiles(PUBLISHED.holmes);
    expect(files).toEqual(expect.arrayContaining(["/fonts/zilla-slab/700.woff2", "/fonts/literata/400.woff2", "/fonts/literata/400i.woff2"]));
  });
});

describe("the house kits", () => {
  it("are five look packs, each a whole kit that passes the save check, with every lock fixed and faces that are licensed and not retired", () => {
    expect(houseKits().map((h) => h.kit.name)).toEqual(["Plain proof", "Commonplace", "Woodcut", "Inscription", "Field notes"]);
    for (const { kit, character } of houseKits()) {
      expect(checkKitForSave(kit).problems, kit.name).toEqual([]);
      expect(kit.locks, kit.name).toEqual({});
      expect(kit.night, kit.name).toBeDefined();
      expect(character, kit.name).toBeTruthy();
      for (const family of [kit.heading.family, kit.body.family]) {
        expect(fontByFamily(family)?.retired, `${kit.name}: ${family}`).toBe(false);
        expect(fontByFamily(family)?.licence, `${kit.name}: ${family}`).toMatch(/^(OFL-1\.1|Apache-2\.0)$/);
      }
    }
  });

  it("are not looks the Ready page offers a world's readers", () => {
    const ids = PACK_CHOICES.look().map((p) => p.id);
    expect(ids).toEqual(expect.arrayContaining(["fog-proof", "silhouette"]));
    for (const id of HOUSE_PACK_IDS) expect(ids).not.toContain(id);
  });
});

describe("the picture a look asks for", () => {
  it("asks for one shape in the size, the art direction, the drafting prompts and the picture rules", () => {
    const [width, height] = PLATE_SIZE.split("x").map(Number);
    expect(width).toBeGreaterThan(height);
    expect(width % 16).toBe(0);
    expect(height % 16).toBe(0);
    for (const look of Object.values(PUBLISHED)) expect(look.plate.direction.endsWith(PLATE_FORMAT)).toBe(true);
    expect(draftPrompt.system).toContain(PLATE_FORMAT);
    expect(repairPrompt.system).toContain(PLATE_FORMAT);
    expect(plateRules("teens", { period: null, setting: null }).some((r) => r.includes(PLATE_FORMAT))).toBe(true);
  });
});
