import { createElement } from "react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WaitingType } from "@/app/t/[slug]/read/WaitingType";
import { waitingEffectFor } from "@/app/t/[slug]/read/WaitingEffect";
import { waitingSceneState } from "@/lib/waiting-scene-state";

const css = readFileSync(path.join(import.meta.dirname, "..", "app", "t", "[slug]", "read", "waiting-type.module.css"), "utf8");
const reader = readFileSync(path.join(import.meta.dirname, "..", "app", "t", "[slug]", "read", "Reader.tsx"), "utf8");
const component = readFileSync(path.join(import.meta.dirname, "..", "app", "t", "[slug]", "read", "WaitingType.tsx"), "utf8");
const effect = readFileSync(path.join(import.meta.dirname, "..", "app", "t", "[slug]", "read", "FogEffect.tsx"), "utf8");
const seam = readFileSync(path.join(import.meta.dirname, "..", "app", "t", "[slug]", "read", "WaitingEffect.tsx"), "utf8");

describe("the typesetter's wait", () => {
  it("keeps the fidget optional and offers a clear handover when words arrive", () => {
    const sceneImage = { src: "/plates/brook-street.webp", alt: "A street already reached in this story." };
    const waiting = renderToStaticMarkup(createElement(WaitingType, { ready: false, sceneImage }));
    expect(waiting).toContain('aria-label="Chapter waiting scene"');
    expect(waiting).toContain('alt="A street already reached in this story."');
    expect(waiting).toContain("Light the lantern");
    expect(waiting).toContain("Move the light through the darkness.");
    expect(waiting).not.toContain("Return to the chapter");

    const ready = renderToStaticMarkup(createElement(WaitingType, { ready: true, sceneImage, onContinue: () => {} }));
    expect(ready).toContain("New words are here.");
    expect(ready).toContain("Return to the chapter");
    expect(ready).not.toContain('role="status"');
  });

  it("stops decorative motion for reduced motion and preserves system colours", () => {
    const forced = css.split("@media (forced-colors: active)")[1];
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
    expect(component).toContain("useSyncExternalStore(");
    expect(component).toContain('const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)"');
    expect(forced).toContain("CanvasText");
  });

  it("offers the handoff only after a visible passage and parks focus without scrolling", () => {
    expect(reader).toContain("ready={sceneState.ready}");
    expect(waitingSceneState({ allSet: false, waiting: true, askedFrom: null, answer: undefined, revealed: 0 })).toEqual({ visible: true, ready: false });
    expect(waitingSceneState({ allSet: false, waiting: false, askedFrom: null, answer: 3, revealed: 0 })).toEqual({ visible: false, ready: false });
    expect(waitingSceneState({ allSet: false, waiting: false, askedFrom: 4, answer: 7, revealed: 4 })).toEqual({ visible: true, ready: true });
    expect(waitingSceneState({ allSet: true, waiting: false, askedFrom: 4, answer: 7, revealed: 4 })).toEqual({ visible: false, ready: false });
    expect(reader).toContain('onContinue={() => document.getElementById("reading-anchor")?.focus({ preventScroll: true })}');
    expect(reader).not.toContain("className={styles.prose} tabIndex={-1}");
    expect(effect).toContain("onPointerMove={(event)");
    expect(seam).toContain('fog: { action: "Wipe the window"');
    expect(seam).toContain("WaitingEffectProps");
    expect(waitingEffectFor("mystery")).toBe("lantern");
    expect(waitingEffectFor("romance")).toBe("candles");
    expect(waitingEffectFor("adventure")).toBe("fog");
  });
});
