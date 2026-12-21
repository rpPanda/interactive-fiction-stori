import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Another } from "@/app/w/[world]/Another";
import { askPhase, excerpt, SLOW_AFTER_MS, startAskOf } from "@/app/w/[world]/rules";

describe("the world page's ask slot", () => {
  const start = Date.parse("2026-12-09T20:00:00Z");

  it("says a title is taking longer once it has run past the promised three minutes, and only while it is planning", () => {
    expect(askPhase("planning", start, start + 60_000)).toBe("planning");
    expect(askPhase("planning", start, start + SLOW_AFTER_MS + 1)).toBe("slow");
    expect(askPhase(undefined, start, start + SLOW_AFTER_MS + 1)).toBe("slow");
    expect(askPhase("ready", start, start + SLOW_AFTER_MS * 3)).toBe("ready");
    expect(askPhase("failed", start, start + 1000)).toBe("failed");
    // A medium or novel story is promised more minutes before it is "taking longer".
    expect(askPhase("planning", start, start + SLOW_AFTER_MS + 1, "medium")).toBe("planning");
    expect(askPhase("planning", start, start + 21 * 60_000, "novel")).toBe("slow");
    expect(startAskOf("medium")).toBe("medium");
    expect(startAskOf(["medium"])).toBeNull();
    expect(startAskOf("<script>")).toBeNull();
  });

  it("says before anyone asks that the story is written for them and its first chapter is about ten to fifteen minutes away", () => {
    const html = renderToStaticMarkup(createElement(Another, { world: "holmes", worldName: "Holmes" }));
    const note = html.indexOf("ready in about ten to fifteen minutes");
    expect(note).toBeGreaterThan(-1);
    expect(note).toBeLessThan(html.indexOf("Ask for a story"));
    expect(html).toContain('<a href="/books">Your books</a>');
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

  it("cuts inside a sentence only when one sentence is longer than the limit", () => {
    const one = `${Array.from({ length: 40 }, (_, i) => `w${i}`).join(" ")}.`;
    expect(excerpt(one, 10)).toBe("w0 w1 w2 w3 w4 w5 w6 w7 w8 w9…");
  });
});
