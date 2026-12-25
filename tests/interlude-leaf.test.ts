import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { InterludeLeaf, leafBlock, statusFor, type InterludeLeafProps, type InterludeWait } from "@/app/t/[slug]/read/InterludeLeaf";
import type { InterludeMaterial, InterludePlate } from "@/app/t/[slug]/read/interlude-material";
import { waitingEffectFor } from "@/app/t/[slug]/read/WaitingEffect";
import { effectForGenre } from "@/lib/reading-experience";

const PASSAGE = "Mara kept the lamp lit until the last train passed.";
const TOLD = "You leave the ledger with Mara.";
const plate: InterludePlate = {
  src: "/covers/mystery.webp",
  alt: "The archive at dusk.",
  placeName: "The Archive",
  width: 1536,
  height: 1024,
  unoptimized: true,
};
const material: InterludeMaterial = {
  passage: { chapter: 2, text: PASSAGE, source: "paragraph" },
  plate,
  letter: {
    chapter: 1,
    attribution: "Mara Vane",
    lines: [
      { kind: "heading", text: "Mara Vane" },
      { kind: "salutation", text: "Dear Dr. Vale," },
      { kind: "break", text: "" },
      { kind: "signature", text: "Mara" },
    ],
  },
  people: ["Mara Vane"],
  stops: [
    { chapter: 1, placeName: "The Archive", toldLine: TOLD, plate },
    { chapter: 2, placeName: "The Quay", toldLine: null, plate: null },
  ],
  records: [{ chapter: 1, heading: "The Archive of Mara", toldLine: TOLD, miniature: plate }],
};
const EMPTY: InterludeMaterial = { passage: null, plate: null, letter: null, people: [], stops: [], records: [] };

const waiting = (stage: "immediate" | "scene" | "activity" | "recall" | "long"): InterludeWait => ({
  phase: "waiting",
  reason: "passage",
  stage,
  nextAt: null,
});

const callbacks = { onOpenPerson: () => {}, onRecap: () => {}, onReturn: () => {} };

function render(over: Partial<InterludeLeafProps> = {}) {
  const props: InterludeLeafProps = { wait: waiting("activity"), mode: "memory", effect: "still", interior: "existing", material, ...callbacks, ...over };
  return renderToStaticMarkup(createElement(InterludeLeaf, props));
}

const count = (html: string, needle: string) => html.split(needle).length - 1;

describe("the leaf's fallback column (experience §4)", () => {
  it("memory keeps its plate and excerpt, and interior off removes the picture only", () => {
    expect(leafBlock("memory", material, "existing")).toEqual({ kind: "memory", plate, excerpt: PASSAGE });
    expect(leafBlock("memory", material, "off")).toEqual({ kind: "memory", plate: null, excerpt: PASSAGE });
  });

  it("memory without a read passage is quiet", () => {
    expect(leafBlock("memory", { ...EMPTY, plate }, "existing")).toEqual({ kind: "quiet" });
  });

  it("letters without a read letter fall back to memory, never to correspondence", () => {
    expect(leafBlock("letters", { ...material, letter: null }, "existing")).toEqual({ kind: "memory", plate, excerpt: PASSAGE });
    expect(leafBlock("letters", material, "existing")).toMatchObject({ kind: "letters", letter: { attribution: "Mara Vane" } });
  });

  it("casebook without known people recaps, and with nothing is quiet", () => {
    expect(leafBlock("casebook", { ...material, people: [] }, "existing")).toMatchObject({ kind: "collection" });
    expect(leafBlock("casebook", EMPTY, "existing")).toEqual({ kind: "quiet" });
  });

  it("journey is quiet with no stops, memory with one, and an ordered list with several", () => {
    expect(leafBlock("journey", { ...material, stops: [] }, "existing")).toEqual({ kind: "quiet" });
    expect(leafBlock("journey", { ...material, stops: material.stops.slice(0, 1) }, "existing")).toEqual({ kind: "memory", plate, excerpt: TOLD });
    expect(leafBlock("journey", material, "existing")).toMatchObject({ kind: "journey", stops: [{ placeName: "The Archive" }, { placeName: "The Quay" }] });
  });

  it("collection is its records or quiet, and quiet never shows a picture", () => {
    expect(leafBlock("collection", material, "existing")).toMatchObject({ kind: "collection", records: [{ heading: "The Archive of Mara" }] });
    expect(leafBlock("collection", EMPTY, "existing")).toEqual({ kind: "quiet" });
    expect(leafBlock("quiet", material, "existing")).toEqual({ kind: "quiet" });
  });
});

describe("the one status sentence", () => {
  it("says what the ready destination offers and claims a saved place only at the long stage, when persisted", () => {
    expect(statusFor({ phase: "ready", destination: "passage" }, undefined, false)).toBe("New words are here.");
    expect(statusFor({ phase: "ready", destination: "choices" }, undefined, false)).toBe("Your choices are ready.");
    expect(statusFor({ phase: "ready", destination: "ending" }, undefined, false)).toBe("The ending is ready.");
    expect(statusFor(waiting("activity"), undefined, true)).toBe("This chapter is still being set.");
    expect(statusFor(waiting("long"), undefined, false)).toBe("This is taking longer than usual.");
    expect(statusFor(waiting("long"), undefined, true)).toBe("Your place is saved. You can return from Your books.");
    expect(statusFor({ phase: "waiting", reason: "part", stage: "scene", nextAt: null }, "planning", false)).toBe("The next part is being planned.");
  });
});

describe("rendering by stage, mode and effect", () => {
  it("shows no picture, activity or flash in the first five seconds, and the links once", () => {
    const html = render({ wait: waiting("immediate"), effect: "lantern" });
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<canvas");
    expect(html).not.toContain("Read the passage");
    expect(html).toContain("This chapter is still being set.");
    expect(html).not.toContain("kept");
    expect(count(html, 'href="/books"')).toBe(1);
    expect(html).toContain("Read the story so far");
  });

  it("reveals the picture and its effect with a skip control at the scene stage", () => {
    const html = render({ wait: waiting("scene"), effect: "lantern" });
    expect(html).toContain("<img");
    expect(html).toContain("aspect-ratio:1.5");
    expect(html).toContain("<canvas");
    expect(html).toContain("Light the lantern");
    expect(html).toContain("Skip this");
    expect(html).not.toContain("Read the passage");
  });

  it("shows the reader's own picture of the passage's chapter from the scene stage, and none with interior off", () => {
    const own = { chapter: 2, src: "/memory-art/story/2", alt: "The lamp in the archive.", placeName: "Chapter two", width: 1536, height: 1024 };
    expect(render({ wait: waiting("immediate"), pictures: [own] })).not.toContain("/memory-art/");
    expect(render({ wait: waiting("scene"), pictures: [own] })).toContain('src="/memory-art/story/2"');
    const off = render({ wait: waiting("scene"), interior: "off", pictures: [own] });
    expect(off).not.toContain("/memory-art/");
    expect(off).not.toContain("<img");
  });

  it("never shows a picture for a chapter the reader has not finished", () => {
    const next = { chapter: 3, src: "/memory-art/story/3", alt: "The quay at night.", placeName: "", width: 1536, height: 1024 };
    expect(render({ wait: waiting("scene"), pictures: [next] })).not.toContain("/memory-art/");
  });

  it("shows no picture in quiet mode", () => {
    const own = { chapter: 2, src: "/memory-art/story/2", alt: "The lamp in the archive.", placeName: "", width: 1536, height: 1024 };
    expect(render({ wait: waiting("scene"), mode: "quiet", pictures: [own] })).not.toContain("/memory-art/");
  });

  it("offers one activity closed at the activity stage, with the excerpt hidden until pressed", () => {
    const html = render({ wait: waiting("activity") });
    expect(html).toContain("Read the passage");
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain(PASSAGE);
  });

  it("offers the recent told line only once the reader is in the recollection stage", () => {
    expect(render({ wait: waiting("activity") })).not.toContain(TOLD);
    expect(render({ wait: waiting("recall") })).toContain(TOLD);
  });

  it("opens nothing a ready wait had not reached, but keeps the return control", () => {
    const early = render({ wait: { phase: "ready", destination: "passage" }, effect: "lantern" });
    expect(early).toContain("Continue reading");
    expect(early).not.toContain("<img");
    expect(early).not.toContain("Read the passage");
    const reachedScene = render({ wait: { phase: "ready", destination: "passage" }, effect: "lantern", stageReached: "scene" });
    expect(reachedScene).toContain("<img");
    expect(reachedScene).not.toContain("Read the passage");
  });

  it("keeps the ready control first and stable for each destination, with no live region", () => {
    const passage = render({ wait: { phase: "ready", destination: "passage" }, effect: "still", stageReached: "activity" });
    expect(passage).toContain("New words are here.");
    expect(passage.indexOf("Continue reading")).toBeLessThan(passage.indexOf("Read the passage"));
    expect(passage).not.toContain("aria-live");
    expect(passage).not.toContain('role="status"');
    expect(render({ wait: { phase: "ready", destination: "choices" } })).toContain("See choices");
    expect(render({ wait: { phase: "ready", destination: "ending" } })).toContain("Read the ending");
  });

  it("keeps the saved-place sentence and the books link once in a long wait", () => {
    const html = render({ wait: waiting("long"), placeSaved: true });
    expect(html).toContain("Your place is saved. You can return from Your books.");
    expect(count(html, 'href="/books"')).toBe(1);
  });

  it("shows the effect as still art under reduced motion and removes the picture under interior off", () => {
    const motionless = render({ wait: waiting("scene"), effect: "lantern", reducedMotion: true });
    expect(motionless).toContain("<img");
    expect(motionless).not.toContain("<canvas");
    expect(motionless).not.toContain("Light the lantern");
    expect(render({ wait: waiting("scene"), interior: "off" })).not.toContain("<img");
  });

  it("keeps only the status and the links when a mode has nothing to show", () => {
    const html = render({ mode: "casebook", material: EMPTY });
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<canvas");
    expect(html).not.toContain("Who you have met");
    expect(html).not.toContain("Skip this");
    expect(html).toContain("Read the story so far");
  });

  it("names each mode's activity, and a letter falls back to the passage control", () => {
    expect(render({ mode: "letters" })).toContain("Unfold the letter");
    expect(render({ mode: "letters", material: { ...material, letter: null } })).toContain("Read the passage");
    expect(render({ mode: "casebook" })).toContain("Who you have met");
    expect(render({ mode: "journey" })).toContain("Follow the journey");
    expect(render({ mode: "collection" })).toContain("Look back over the chapters");
    expect(render({ mode: "quiet" })).not.toContain("Read the passage");
  });

  it("keeps the status to words: no count, percentage, timer or spinner", () => {
    const html = render({ wait: waiting("long"), placeSaved: true, effect: "fog" }).replace(/style="[^"]*"/g, "");
    expect(html).not.toMatch(/progress|spinner|ETA|countdown|%/i);
  });
});

describe("one mapping from genre to effect", () => {
  it("waitingEffectFor delegates to effectForGenre", () => {
    for (const genre of ["mystery", "romance", "adventure"] as const) {
      expect(waitingEffectFor(genre)).toBe(effectForGenre(genre));
    }
  });
});
