// The stress kits (tests/stress-kit-fixture.ts) on the reading page: each passes the save check, the page carries the values
// each kit sets, Edge's ink pairs sit between 4.5:1 and 4.7:1 by day and at night, and Plain is every default. Rendered to a
// string; the browser pass checks the same kits on the laid-out page.
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { checkKitForSave } from "@/lib/kit";
import { kitData } from "@/lib/kit-style";
import { defaultGroups, type Groups } from "@/lib/kit-vocab";
import { CONTRAST_PAIRS, contrast } from "@/lib/look";
import { nightOf } from "@/lib/reading-kit";
import { NEUTRAL_LOOK } from "@/src/looks/current";
import { SAMPLE_PATHS, SAMPLE_STORY, SAMPLE_TITLE } from "@/src/looks/sample-chapter";
import { DENSE, EDGE, PLAIN, STRESS_KITS } from "./stress-kit-fixture";

vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("next/navigation", () => ({ notFound: () => {}, redirect: () => {}, useRouter: () => ({}), useSearchParams: () => new URLSearchParams() }));

const pageOf = async (look: ComponentProps<typeof import("@/app/t/[slug]/read/Reader").Reader>["look"], night: "day" | "night") => {
  const { Reader } = await import("@/app/t/[slug]/read/Reader");
  return renderToStaticMarkup(
    createElement(Reader, { slug: SAMPLE_TITLE.slug, title: SAMPLE_TITLE, story: SAMPLE_STORY, look, samples: true, sampleData: { places: {}, paths: SAMPLE_PATHS }, comfort: { night, step: "standard" } }),
  );
};

/** The custom properties the reader's root element carries, as the page renders them. */
const pageStyle = (html: string): Record<string, string> => {
  const root = html.match(/<main\b[^>]*>/g)?.find((tag) => tag.includes("data-mode")) ?? "";
  const style = root.match(/style="([^"]*)"/)?.[1] ?? "";
  return Object.fromEntries(
    style
      .split(";")
      .filter(Boolean)
      .map((declaration) => {
        const at = declaration.indexOf(":");
        return [declaration.slice(0, at), declaration.slice(at + 1)];
      }),
  );
};

describe("the stress kits", () => {
  it("each passes the save check, so it can be saved and offered to an author", () => {
    for (const [name, kit] of Object.entries(STRESS_KITS)) expect(checkKitForSave(kit).problems, name).toEqual([]);
  });

  it("Dense sets the page's own values, and they reach the rendered page", async () => {
    const day = await pageOf(DENSE, "day");
    expect(pageStyle(day)).toMatchObject({
      "--body-size": "1.375rem",
      "--leading": "1.4",
      "--measure": "36em",
      "--initial-lines": "4",
      "--vignette": "1",
      "--ground": "#efe6d2",
      "--ink": "#1f1a14",
      // The slow tempo scales the flood (1900ms) and the bleed (900ms); both stay under the 2400ms ceiling.
      "--arrive-ms": "2375ms",
      "--reveal-ms": "1125ms",
    });
    for (const [attr, value] of Object.entries(kitData(DENSE))) expect(day.includes(`${attr}="${value}"`), `${attr}="${value}"`).toBe(true);
    expect(day.includes('data-initial="dropped"')).toBe(true);
  });

  it("Edge keeps every ink pair between 4.5:1 and 4.7:1, by day and at night, on wove paper", () => {
    for (const [light, colours] of [
      ["day", EDGE.colors],
      ["night", nightOf(EDGE).colors],
    ] as const)
      for (const pair of CONTRAST_PAIRS) {
        const ratio = contrast(colours[pair.fg], colours[pair.bg]);
        expect(ratio, `${light}: ${pair.label}`).toBeGreaterThanOrEqual(4.5);
        expect(ratio, `${light}: ${pair.label}`).toBeLessThanOrEqual(4.7);
      }
    expect(EDGE.paper.texture).toBe("wove");
    expect(EDGE.night).toBeDefined();
  });

  it("Plain is every default: each group is the house default, with no night page and no locks", () => {
    const groups = defaultGroups();
    expect(Object.fromEntries((Object.keys(groups) as (keyof Groups)[]).map((key) => [key, PLAIN[key]]))).toEqual(groups);
    expect(PLAIN.night).toBeUndefined();
    expect(PLAIN.locks).toEqual({});
    expect(kitData(PLAIN)).toEqual(kitData(NEUTRAL_LOOK));
  });

  it("renders each kit by day and at night, the reader's light over the kit's own", async () => {
    const night = await pageOf(EDGE, "night");
    expect(night.includes('data-mode="night"')).toBe(true);
    expect(pageStyle(night)).toMatchObject({ "--night-ground": "#15130f", "--night-leaf": "#171511", "--night-ink": "#8d7b7b", "--night-ink-2": "#80806e" });
    expect((await pageOf(DENSE, "night")).includes('data-texture="foxing"')).toBe(true);
    expect((await pageOf(PLAIN, "day")).includes('data-texture="none"')).toBe(true);
  });
});
