// The author's preview of a reading experience without a browser: the wait lengths on the reader's own thresholds, the
// experience it draws from, the sample text it may show, and what the opening renders from the candidate's text.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WAIT_EXCLUSIONS } from "@/app/samples/[slug]/read/wait-fixture";
import { ReadingPreview } from "@/app/worlds/[worldId]/stories/[candidateId]/ReadingPreview";
import { previewMaterial, SAMPLE_LABEL, sampleChapter, sampleChoiceLabels, sampleParagraphs, shownExperience, waitFor } from "@/app/worlds/[worldId]/stories/[candidateId]/reading-preview-state";
import { PUBLISHED_KITS } from "@/lib/published-looks";
import { buildCustomExperience } from "@/lib/reading-recipes";

const worldKit = structuredClone(PUBLISHED_KITS.holmes);
const OPENING = "The lamp was lit at dusk, and nobody on Brook Street asked why.";

describe("the preview's wait lengths", () => {
  it("follow the reader's own thresholds, and ready is the content arriving at once", () => {
    expect(waitFor(0)).toMatchObject({ phase: "waiting", stage: "immediate", nextAt: 5_000 });
    expect(waitFor(5)).toMatchObject({ phase: "waiting", stage: "scene", nextAt: 20_000 });
    expect(waitFor(20)).toMatchObject({ phase: "waiting", stage: "activity", nextAt: 45_000 });
    expect(waitFor(45)).toMatchObject({ phase: "waiting", stage: "recall", nextAt: 75_000 });
    expect(waitFor(75)).toMatchObject({ phase: "waiting", stage: "long", nextAt: null });
    expect(waitFor(120)).toMatchObject({ phase: "waiting", stage: "long", nextAt: null });
    expect(waitFor("ready")).toEqual({ phase: "ready", destination: "passage" });
  });
});

describe("what the preview draws from", () => {
  it("shows the world's own design when the story has no experience, and the experience as it is otherwise", () => {
    expect(shownExperience(null, worldKit, "mystery")).toMatchObject({ source: "world", recipe: null, interlude: "memory", effect: "lantern", interior: "existing" });
    expect(shownExperience(null, worldKit, "mystery").kit).toEqual(worldKit);

    const gaslight = buildCustomExperience("gaslight", worldKit);
    expect(shownExperience(gaslight, worldKit, "mystery")).toEqual(gaslight);
  });

  it("leaves the picture out only when the author chooses it, and never shows the unchosen sample material", () => {
    expect(previewMaterial(false).plate).toBeNull();
    expect(previewMaterial(true).plate?.src).toBe("/covers/ifstori-share.png");

    const chapter = sampleChapter();
    expect(chapter).toBeDefined();
    const sampleText = JSON.stringify([sampleParagraphs(chapter!), sampleChoiceLabels(chapter!), previewMaterial(true)]);
    expect(sampleText).not.toContain(WAIT_EXCLUSIONS.siblingName);
    expect(sampleText).not.toContain(WAIT_EXCLUSIONS.futureParagraph);
  });
});

describe("the preview page", () => {
  const props = { storyTitle: "The Lamp on Brook Street", genre: "mystery" as const, worldKit, experience: null };

  it("opens on the candidate's own opening, with the controls outside the book and no sample label", () => {
    const html = renderToStaticMarkup(createElement(ReadingPreview, { ...props, openingText: [OPENING] }));
    expect(html).toContain(OPENING);
    expect(html).not.toContain(SAMPLE_LABEL);
    expect(html).toContain("Preview as a reader");
    expect(html).toContain("Reset preview");
  });

  it("says so when the draft is invalid, and says when the opening is not written", () => {
    expect(renderToStaticMarkup(createElement(ReadingPreview, { ...props, openingText: [OPENING], stale: true }))).toContain("your last valid settings");
    expect(renderToStaticMarkup(createElement(ReadingPreview, { ...props, openingText: [] }))).toContain("The opening is not written yet.");
  });
});
