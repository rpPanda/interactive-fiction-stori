// The stress kits (tests/stress-kit-fixture.ts) on the reading page: each passes the save check, the page wears the values
// each kit sets, Edge's ink pairs sit between 4.5:1 and 4.7:1 by day and at night, and Plain wears the page as it always was.
// Rendered to a string; the browser pass checks the same kits on the laid-out page.
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { checkKitForSave } from "@/lib/kit";
import { kitData } from "@/lib/kit-style";
import { CONTRAST_PAIRS, contrast, lookStyle } from "@/lib/look";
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

describe("the stress kits", () => {
  it("each passes the save check, so it can be saved and offered to an author", () => {
    for (const [name, kit] of Object.entries(STRESS_KITS)) expect(checkKitForSave(kit).problems, name).toEqual([]);
  });

  it("Dense sets the page's own values, and its attributes reach the markup", async () => {
    const html = await pageOf(DENSE, "day");
    for (const [attr, value] of Object.entries(kitData(DENSE))) expect(html.includes(`${attr}="${value}"`), `${attr}="${value}"`).toBe(true);
    expect(lookStyle(DENSE)).toMatchObject({ "--initial-lines": "4", "--vignette": "1", "--body-size": "1.375rem", "--leading": "1.4", "--measure": "36em" });
    // The slow tempo scales the flood (1900ms) and the bleed (900ms); both stay under the 2400ms ceiling.
    expect(lookStyle(DENSE)).toMatchObject({ "--arrive-ms": "2375ms", "--reveal-ms": "1125ms" });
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

  it("Plain is every default, so the page wears what it always wore", () => {
    expect(kitData(PLAIN)).toEqual(kitData(NEUTRAL_LOOK));
    expect(lookStyle(PLAIN)).toEqual(lookStyle(NEUTRAL_LOOK));
    expect(PLAIN.night).toBeUndefined();
  });

  it("renders each kit by day and at night, the reader's light over the kit's own", async () => {
    expect((await pageOf(EDGE, "night")).includes('data-mode="night"')).toBe(true);
    expect((await pageOf(DENSE, "night")).includes('data-texture="foxing"')).toBe(true);
    expect((await pageOf(PLAIN, "day")).includes('data-texture="none"')).toBe(true);
  });
});
