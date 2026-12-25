import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { passageEnds } from "@/lib/story";
import { stepAt, waitJourney, WAIT_EXCLUSIONS, type WaitStep } from "@/app/samples/[slug]/read/wait-fixture";

const root = path.join(import.meta.dirname, "..");
const fixture = readFileSync(path.join(root, "app", "samples", "[slug]", "read", "wait-fixture.ts"), "utf8");
const sample = readFileSync(path.join(root, "lib", "reading.ts"), "utf8");

describe("the synthetic wait journey", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("is the same every time it is built, whatever the clock and randomness say", () => {
    const once = JSON.stringify(waitJourney());
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.42);
    expect(JSON.stringify(waitJourney())).toBe(once);
    vi.setSystemTime(new Date("2030-12-31T23:59:59Z"));
    expect(JSON.stringify(waitJourney())).toBe(once);
  });

  it("reaches each state of the wait in order, with the art, letter and passage rules the reader depends on", () => {
    const steps = waitJourney();
    expect(steps.map((s) => s.name)).toEqual([
      "fast-ready",
      "pending-choice",
      "partial-chapter",
      "partial-still-unreadable",
      "delayed-offer",
      "completed-chapter",
      "part-break",
      "part-break-no-art",
      "part-break-broken-art",
      "chapter-failed",
      "chapter-blocked",
      "closed",
      "empty-opening",
      "letter-read",
    ]);
    const times = steps.map((s) => s.atMs);
    expect(new Set(times).size).toBe(times.length);
    expect(times).toEqual([...times].sort((a, b) => a - b));

    const named = (name: string) => steps.find((s) => s.name === name)!.input;
    const [available, absent, broken] = ["part-break", "part-break-no-art", "part-break-broken-art"].map((n) => named(n).interludeArt);
    expect(available).toBe("/covers/ifstori-share.png");
    expect(existsSync(path.join(root, "public", available ?? ""))).toBe(true);
    expect(absent).toBeNull();
    expect(existsSync(path.join(root, "public", broken ?? ""))).toBe(false);

    expect(named("part-break").chapters.at(-1)).toMatchObject({ endsPart: true, chosen: { id: "office" } });
    const partial = named("partial-still-unreadable").chapters.at(-1)!;
    expect(passageEnds(partial.paragraphs, partial.paragraphs.length, partial.paragraphs.length, false)).toEqual([]);

    const letter = named("letter-read").chapters[0];
    expect(letter.sections?.[0]?.form).toBe("letter");
    expect(letter.paragraphs.map((p) => p.kind)).toEqual(["date", "salutation", "prose", "prose", "signature"]);
  });

  it("never shows the sibling-only name or the future paragraph, though the sample holds both", () => {
    const { siblingName, futureParagraph } = WAIT_EXCLUSIONS;
    expect(sample).toContain(siblingName);
    expect(sample).toContain(futureParagraph);
    const shown = JSON.stringify(waitJourney());
    expect(shown).not.toContain(siblingName);
    expect(shown).not.toContain(futureParagraph);
  });

  it("imports only sample content and pure view code, with no database, network or server action", () => {
    const imports = [...fixture.matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]);
    expect(imports).toEqual(["@/lib/story", "@/lib/reading"]);
    expect(fixture).not.toMatch(/use server|\bfetch\b|\bdb\b/);
  });

  it("moves with the fake clock and stops before the first step", () => {
    const steps: WaitStep[] = waitJourney();
    expect([0, 1_000, 31_000, 76_000, 121_000].map((ms) => stepAt(steps, ms)?.name)).toEqual([
      "fast-ready",
      "pending-choice",
      "partial-chapter",
      "partial-still-unreadable",
      "completed-chapter",
    ]);
    expect(stepAt(steps, -1)).toBeUndefined();
  });
});
