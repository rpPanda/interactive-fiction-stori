// The author's preview of a reading experience without a browser: the wait lengths on the reader's own thresholds, the
// experience it draws from, the sample text and places it may show, the opening with the reader's name filled in, and a
// books link that cannot navigate or prefetch from the preview.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { InterludeLeaf } from "@/app/t/[slug]/read/InterludeLeaf";
import { PartEnd } from "@/app/t/[slug]/read/KitParts";
import { ReadingPreview } from "@/app/worlds/[worldId]/stories/[candidateId]/ReadingPreview";
import {
  DEFAULT_CHOICE_ID,
  previewInterludeKey,
  previewMaterial,
  previewPictures,
  SAMPLE_LABEL,
  samplePartEnd,
  sampleChapter,
  sampleChoices,
  sampleParagraphs,
  sampleTold,
  shownExperience,
  SURFACES,
  waitFor,
} from "@/app/worlds/[worldId]/stories/[candidateId]/reading-preview-state";
import { groupsOf, kitData } from "@/lib/kit-style";
import { PUBLISHED_KITS } from "@/lib/published-looks";
import { buildCustomExperience } from "@/lib/reading-recipes";

const worldKit = structuredClone(PUBLISHED_KITS.holmes);
const frequency = groupsOf(worldKit).pictures.frequency;
const OPENING = "The lamp was lit at dusk, and nobody on Brook Street asked why.";

// The same exclusion controls as tests/wait-fixture.test.ts: text only in branches the journey never takes.
const WAIT_EXCLUSIONS = {
  siblingName: "Watson",
  futureParagraph: "turned the Mount Street lamps back on at ten",
};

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
    expect(previewMaterial(false, frequency, DEFAULT_CHOICE_ID).plate).toBeNull();
    expect(previewMaterial(true, frequency, DEFAULT_CHOICE_ID).plate?.src).toMatch(/^\/story-art\/v1\/.+\.webp$/);

    const chapter = sampleChapter();
    expect(chapter).toBeDefined();
    const sampleText = JSON.stringify([sampleParagraphs(chapter!), sampleChoices(chapter!), previewMaterial(true, frequency, DEFAULT_CHOICE_ID)]);
    expect(sampleText).not.toContain(WAIT_EXCLUSIONS.siblingName);
    expect(sampleText).not.toContain(WAIT_EXCLUSIONS.futureParagraph);
  });

  it("changes the interlude identity with each scene-defining author control", () => {
    const base = {
      wait: 20 as const,
      picture: true,
      interlude: "memory" as const,
      interior: "existing" as const,
      frequency: "chapter" as const,
      choiceId: DEFAULT_CHOICE_ID,
    };
    const key = previewInterludeKey(base);
    const changed = [
      { ...base, wait: 5 as const },
      { ...base, picture: false },
      { ...base, interlude: "casebook" as const },
      { ...base, interior: "off" as const },
      { ...base, frequency: "place" as const },
      { ...base, choiceId: "trap" },
    ];

    for (const input of changed) expect(previewInterludeKey(input)).not.toBe(key);
  });

  it("names the sample's places, so a journey shows its stops, and a stop's line is the choice the author picked", () => {
    const { stops } = previewMaterial(true, frequency, "trap");
    expect(stops.map((stop) => stop.placeName)).toEqual(["Brook Street, Mayfair", "Hanway Street"]);
    expect(stops[1].toldLine).toBe(sampleTold("trap"));
  });
});

describe("the preview page", () => {
  const props = { storyTitle: "The Lamp on Brook Street", genre: "mystery" as const, worldKit, experience: null };

  it("opens on the candidate's own opening, with the reader's name filled in and no sample label", () => {
    const html = renderToStaticMarkup(createElement(ReadingPreview, { ...props, openingText: [OPENING, "{first} lit the last lamp, and {name} watched it go out."] }));
    expect(html).toContain(OPENING);
    expect(html).toContain("Agnes lit the last lamp, and Agnes Pell watched it go out.");
    expect(html).not.toContain(SAMPLE_LABEL);
    expect(html).toContain("Preview as a reader");
    expect(html).toContain("Reset preview");
  });

  it("says so when the draft is invalid, and says when the opening is not written", () => {
    expect(renderToStaticMarkup(createElement(ReadingPreview, { ...props, openingText: [OPENING], stale: true }))).toContain("your last valid settings");
    expect(renderToStaticMarkup(createElement(ReadingPreview, { ...props, openingText: [] }))).toContain("The opening is not written yet.");
  });

  it("sets the book root's frame from the effective kit and carries the same kit data as the reader", () => {
    const library = buildCustomExperience("the-library", worldKit);
    const plateFrame: "bare" | "ruled" = library.kit.marks.plateFrame === "ruled" ? "bare" : "ruled";
    const kit = { ...library.kit, marks: { ...library.kit.marks, plateFrame } };
    const experience = { ...library, kit };
    const html = renderToStaticMarkup(createElement(ReadingPreview, { ...props, experience }));

    expect(html).toContain(`data-frame="${plateFrame}"`);
    for (const [name, value] of Object.entries(kitData(kit))) {
      expect(html).toContain(`${name}="${value}"`);
    }
  });

  it("shows a chapter picture for picture-bearing recipes, but none when the author marks it missing", () => {
    for (const recipeId of ["the-library", "gaslight"] as const) {
      const experience = buildCustomExperience(recipeId, worldKit);
      const material = previewMaterial(true, groupsOf(experience.kit).pictures.frequency, DEFAULT_CHOICE_ID);
      expect(material.plate).not.toBeNull();
      expect(material.passage).not.toBeNull();
      const pictures = previewPictures(material);
      expect(pictures).toEqual([
        {
          src: material.plate!.src,
          alt: material.plate!.alt,
          width: material.plate!.width,
          height: material.plate!.height,
          chapter: material.passage!.chapter,
        },
      ]);
      const [picture] = pictures;
      expect(picture).toBeDefined();
      const html = renderToStaticMarkup(
        createElement(InterludeLeaf, {
          wait: waitFor(5),
          mode: experience.interlude,
          effect: experience.effect,
          interior: experience.interior,
          material,
          pictures: [picture],
          onOpenPerson: () => {},
          onRecap: () => {},
          onReturn: () => {},
        }),
      );

      expect(html).toContain(`src="${picture.src}"`);
      expect(html).not.toContain("<figcaption");
    }

    const missingMaterial = previewMaterial(false, frequency, DEFAULT_CHOICE_ID);
    const missingPictures = previewPictures(missingMaterial);
    const missingHtml = renderToStaticMarkup(
      createElement(InterludeLeaf, {
        wait: waitFor(5),
        mode: "memory",
        effect: "still",
        interior: "existing",
        material: missingMaterial,
        pictures: missingPictures,
        onOpenPerson: () => {},
        onRecap: () => {},
        onReturn: () => {},
      }),
    );
    expect(missingPictures).toEqual([]);
    expect(missingHtml).not.toContain("/story-art/v1/");
  });

  it("offers a labeled part transition from the synthetic route using the reader's part-end markup", () => {
    expect(SURFACES).toContain("part-end");
    expect(SAMPLE_LABEL).toBe("Sample scene — not part of this story");
    const partEnd = samplePartEnd();
    const html = renderToStaticMarkup(createElement(PartEnd, { ...partEnd, onWho: () => {}, blankRef: () => {} }));
    expect(partEnd.stage).toBe("writing");
    expect(html).toContain("The story so far");
    expect(html).toContain("The next part is being written.");
  });
});

describe("the books link in the preview", () => {
  it("is a button, so it neither navigates nor prefetches", () => {
    const html = renderToStaticMarkup(
      createElement(InterludeLeaf, {
        wait: waitFor(45),
        mode: "journey",
        effect: "fog",
        interior: "existing",
        material: previewMaterial(true, frequency, DEFAULT_CHOICE_ID),
        onOpenPerson: () => {},
        onRecap: () => {},
        onReturn: () => {},
        onBooks: () => {},
      }),
    );
    expect(html).toContain(">Your books</button>");
    expect(html).not.toContain('href="/books"');
  });
});
