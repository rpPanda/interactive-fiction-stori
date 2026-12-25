import { createElement } from "react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WaitingType } from "@/app/t/[slug]/read/WaitingType";
import { waitBoundaryDelay, waitStageAt } from "@/app/t/[slug]/read/Reader";
import { waitingEffectFor } from "@/app/t/[slug]/read/WaitingEffect";

const css = readFileSync(path.join(import.meta.dirname, "..", "app", "t", "[slug]", "read", "waiting-type.module.css"), "utf8");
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

  it("schedules each integrated wait boundary", () => {
    expect(waitStageAt(4_999)).toBe("immediate");
    expect(waitStageAt(5_000)).toBe("scene");
    expect(waitStageAt(20_000)).toBe("activity");
    expect(waitStageAt(45_000)).toBe("recall");
    expect(waitStageAt(75_000)).toBe("long");
    expect(waitBoundaryDelay({ phase: "waiting", reason: "passage", stage: "recall", nextAt: 75_000 }, 74_999)).toBe(1);
    expect(waitBoundaryDelay({ phase: "waiting", reason: "passage", stage: "long", nextAt: null }, 120_000)).toBeNull();
    expect(effect).toContain("onPointerMove={(event)");
    expect(seam).toContain('fog: { action: "Wipe the window"');
    expect(seam).toContain("WaitingEffectProps");
    expect(waitingEffectFor("mystery")).toBe("lantern");
    expect(waitingEffectFor("romance")).toBe("candles");
    expect(waitingEffectFor("adventure")).toBe("fog");
  });
});
