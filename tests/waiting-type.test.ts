import { createElement } from "react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WaitingType } from "@/app/t/[slug]/read/WaitingType";

const css = readFileSync(path.join(import.meta.dirname, "..", "app", "t", "[slug]", "read", "waiting-type.module.css"), "utf8");

describe("the typesetter's wait", () => {
  it("keeps the fidget optional and offers a clear handover when words arrive", () => {
    const waiting = renderToStaticMarkup(createElement(WaitingType, { ready: false }));
    expect(waiting).toContain('aria-label="Turn letter A"');
    expect(waiting).toContain("Tap a letter to turn the type.");
    expect(waiting).not.toContain("Return to the chapter");

    const ready = renderToStaticMarkup(createElement(WaitingType, { ready: true, onContinue: () => {} }));
    expect(ready).toContain("The next words are ready.");
    expect(ready).toContain("Return to the chapter");
    expect(ready).not.toContain('role="status"');
  });

  it("stops decorative motion for reduced motion and preserves system colours", () => {
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
    expect(css).toContain("@media (forced-colors: active)");
    expect(css).toContain("CanvasText");
  });
});
