import { createElement } from "react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WaitingType } from "@/app/t/[slug]/read/WaitingType";

const css = readFileSync(path.join(import.meta.dirname, "..", "app", "t", "[slug]", "read", "waiting-type.module.css"), "utf8");
const reader = readFileSync(path.join(import.meta.dirname, "..", "app", "t", "[slug]", "read", "Reader.tsx"), "utf8");

describe("the typesetter's wait", () => {
  it("keeps the fidget optional and offers a clear handover when words arrive", () => {
    const waiting = renderToStaticMarkup(createElement(WaitingType, { ready: false }));
    expect(waiting).toContain('aria-label="Turn letter A"');
    expect(waiting).toContain("Tap a letter to turn the type.");
    expect(waiting).not.toContain("Return to the chapter");

    const ready = renderToStaticMarkup(createElement(WaitingType, { ready: true, onContinue: () => {} }));
    expect(ready).toContain("New words are here.");
    expect(ready).toContain("Return to the chapter");
    expect(ready).not.toContain('role="status"');
  });

  it("stops decorative motion for reduced motion and preserves system colours", () => {
    const reduced = css.split("@media (prefers-reduced-motion: reduce)")[1]?.split("@media (forced-colors: active)")[0];
    const forced = css.split("@media (forced-colors: active)")[1];
    expect(reduced).toMatch(/\.letter\s*\{\s*animation:\s*none;/);
    expect(forced).toContain("CanvasText");
  });

  it("offers the handoff only after a visible passage and parks focus without scrolling", () => {
    expect(reader).toContain("ready={shown > 0}");
    expect(reader).toContain('onContinue={() => document.getElementById("reading-anchor")?.focus({ preventScroll: true })}');
    expect(reader).not.toContain("className={styles.prose} tabIndex={-1}");
  });
});
