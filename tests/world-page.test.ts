import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Another, Developing } from "@/app/w/[world]/Another";
import { askPhase, excerpt, openingWords, SLOW_AFTER_MS, startAskOf } from "@/app/w/[world]/rules";
import { stateWord } from "@/app/worlds/[worldId]/stories/page";
import { STATE_WORD } from "@/app/worlds/[worldId]/titles/page";

describe("the world page's ask slot", () => {
  const start = Date.parse("2026-12-09T20:00:00Z");

  it("says a title is taking longer once it has run past its length's limit, and only while it is planning", () => {
    expect(askPhase("planning", start, start + 60_000)).toBe("planning");
    expect(askPhase("planning", start, start + SLOW_AFTER_MS + 1)).toBe("slow");
    expect(askPhase(undefined, start, start + SLOW_AFTER_MS + 1)).toBe("slow");
    expect(askPhase("ready", start, start + SLOW_AFTER_MS * 3)).toBe("ready");
    expect(askPhase("failed", start, start + 1000)).toBe("failed");
    // A medium or novel story has more time before it is "taking longer".
    expect(askPhase("planning", start, start + SLOW_AFTER_MS + 1, "medium")).toBe("planning");
    expect(askPhase("planning", start, start + 15 * 60_000 + 1, "medium")).toBe("slow");
    expect(askPhase("planning", start, start + 21 * 60_000, "novel")).toBe("slow");
    expect(startAskOf("medium")).toBe("medium");
    expect(startAskOf(["medium"])).toBeNull();
    expect(startAskOf("<script>")).toBeNull();
  });

  it("words every length the same, before a story is asked for and after, and gives no time", () => {
    const time = /minutes?|quarter|longer while|a few/;
    const before = renderToStaticMarkup(createElement(Another, { world: "holmes", worldName: "Holmes" }));
    const note = before.indexOf("It is written for you.");
    expect(note).toBeGreaterThan(-1);
    expect(note).toBeLessThan(before.indexOf("Ask for a story"));
    expect(before).toContain('<a href="/books">Your books</a>');
    expect(before).not.toMatch(time);
    const after = (length?: "medium" | "novel") =>
      renderToStaticMarkup(createElement(Developing, { ask: { key: "k", world: "holmes", at: Date.now(), length }, shouldPoll: false, onAsk: () => undefined, onReady: () => undefined, onError: () => undefined }));
    expect(after()).toContain("Being prepared for you.");
    expect(after("medium")).toContain("Being prepared for you.");
    expect(after("novel")).toContain("Being prepared for you.");
    expect(after()).not.toMatch(time);
    const own = renderToStaticMarkup(
      createElement(Developing, {
        ask: { key: "own", world: "holmes", at: Date.now(), cast: { default: "leads-central", presence: {} } },
        shouldPoll: false,
        onAsk: () => undefined,
        onReady: () => undefined,
        onError: () => undefined,
      }),
    );
    expect(own).toContain("Your book is being prepared.");
  });
});

describe("author story preparation labels", () => {
  it("uses one prepared state for planning and writing, while queued planning stays distinct", () => {
    expect(stateWord({ published: false, state: "planning", working: true })).toBe("Being prepared");
    expect(stateWord({ published: false, state: "writing", working: true })).toBe("Being prepared");
    expect(stateWord({ published: false, state: "planning", working: false })).toBe("Waiting to be planned");
    expect(STATE_WORD.writing).toBe("Being prepared");
  });
});

describe("the page set in the world's look", () => {
  const sentence = (n: number) => `${Array.from({ length: 9 }, (_, i) => `w${n}${i}`).join(" ")}.`;

  it("keeps a short passage whole and cuts a long one at a sentence", () => {
    expect(excerpt("A quarter to nine on Wednesday.")).toBe("A quarter to nine on Wednesday.");
    const long = Array.from({ length: 12 }, (_, i) => sentence(i)).join(" ");
    const cut = excerpt(long, 30);
    expect(cut.endsWith(".")).toBe(true);
    expect(cut.split(/\s+/).length).toBeLessThanOrEqual(30);
    expect(long.startsWith(cut)).toBe(true);
  });

  it("opens a book at whole sentences of its first two paragraphs, and leaves the second out when it does not fit", () => {
    expect(openingWords(["One. Two.", "Three."])).toEqual(["One. Two.", "Three."]);
    const long = Array.from({ length: 9 }, (_, i) => sentence(i)).join(" ");
    expect(openingWords([long, "Three."])).toEqual([long]);
    expect(openingWords([sentence(1), Array.from({ length: 120 }, (_, i) => `w${i}`).join(" ")])).toEqual([sentence(1)]);
    expect(openingWords([])).toEqual([""]);
  });

  it("cuts inside a sentence only when one sentence is longer than the limit", () => {
    const one = `${Array.from({ length: 40 }, (_, i) => `w${i}`).join(" ")}.`;
    expect(excerpt(one, 10)).toBe("w0 w1 w2 w3 w4 w5 w6 w7 w8 w9…");
  });
});
