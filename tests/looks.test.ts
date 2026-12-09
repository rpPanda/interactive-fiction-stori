import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BANDS, checkLook, lookFontFiles } from "@/lib/look";
import { PLATE_SIZE, plateInstruction } from "@/lib/plate-prompt";
import { PUBLISHED } from "@/lib/published-looks";
import { settleCandidates } from "@/src/looks/draft";
import { draftPrompt, repairPrompt, type Candidate } from "@/src/looks/prompt";
import { platePrompt } from "@/src/plates/draw";

const good: Candidate = {
  name: "Proof",
  rationale: "Fits.",
  ground: "#f2eadb",
  leaf: "#e9ddc8",
  ink: "#28231e",
  ink2: "#514334",
  hair: "#c7b89e",
  headingFamily: "Zilla Slab",
  headingWeight: 700,
  headingTracking: 0,
  bodyFamily: "Literata",
  bodySize: 1.125,
  bodyLeading: 1.6,
  bodyMeasure: 30,
  choiceMark: "rule",
  close: "rule",
  plateFrame: "bare",
  plateDirection: "A wood engraving in one ink. Wide landscape format.",
  plateBlend: "multiply",
};
const faint = { ...good, name: "Faint", ink2: "#b0a590" };
const heavy = { ...good, name: "Heavy", headingWeight: 900 };

describe("drafted looks", () => {
  it("keeps passing candidates, repairs a failing one once, and drops it if the repair still fails", async () => {
    const repair = vi.fn(async (c: Candidate, problems: string[]) => {
      expect(problems.length).toBeGreaterThan(0);
      return c.name === "Faint" ? { ...c, ink2: "#514334" } : { ...c, headingWeight: 800 };
    });
    const { kept, dropped } = await settleCandidates([good, faint, heavy], repair);
    expect(repair).toHaveBeenCalledTimes(2);
    expect(kept.map((k) => [k.look.name, k.repaired])).toEqual([
      ["Proof", false],
      ["Faint", true],
    ]);
    expect(dropped).toEqual([{ name: "Heavy", problems: [expect.stringMatching(/heading\.weight: Zilla Slab has no weight 800/)] }]);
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

  it("preloads the body face in roman and italic 400, with the heading's file", () => {
    const files = lookFontFiles(PUBLISHED.holmes);
    expect(files).toEqual(expect.arrayContaining(["/fonts/zilla-slab/700.woff2", "/fonts/literata/400.woff2", "/fonts/literata/400i.woff2"]));
  });
});

describe("the picture a look asks for", () => {
  it("is built once, for the editor's preview and the real draw, in the landscape that the size and the looks ask for", () => {
    const era = { period: "London in 1889", setting: "Victorian London" };
    const place = { id: "p", name: "Baker Street", description: "A long street of tall brick houses.", mentions: 1, names: ["Baker Street"] };
    const preview = plateInstruction(PUBLISHED.holmes, { name: place.name, details: [place.description] }, "teens", era);
    expect(platePrompt(PUBLISHED.holmes, place, undefined, "teens", era)).toBe(preview);

    const [width, height] = PLATE_SIZE.split("x").map(Number);
    expect(width / height).toBe(1.5);
    expect(preview).toContain("Wide landscape composition, three across to two high");
    for (const look of Object.values(PUBLISHED)) expect(look.plate.direction).toMatch(/Wide landscape format\.$/);
    expect(draftPrompt.system).toContain('"Wide landscape format."');
    expect(repairPrompt.system).toContain('"Wide landscape format."');
  });
});
