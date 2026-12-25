"use client";

// The signature moment. The picture panel grows to fill the screen, the bands slide
// away, and the page floods with the cover's band colour. Reduced motion: a cross-fade.

const GROW = 950;
const FLOOD_AT = 700;
const FLOOD = 600;
const EASE_OUT = "cubic-bezier(0.16, 1, 0.3, 1)";

export function openBook(cover: HTMLElement): { done: Promise<void>; undo: () => void; settle: () => void } {
  const band = getComputedStyle(cover).backgroundColor;
  const overlay = document.createElement("div");
  overlay.setAttribute("aria-hidden", "true");
  Object.assign(overlay.style, {
    position: "fixed",
    inset: "0",
    zIndex: "100",
    pointerEvents: "none",
  });

  const floodLayer = document.createElement("div");
  // Above the growing picture (1) and the sliding bands (2), so the flood covers both.
  Object.assign(floodLayer.style, { position: "absolute", inset: "0", zIndex: "3", background: band, opacity: "0" });

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const undo = () => {
    overlay.remove();
    cover.style.visibility = "";
  };

  /** Lets the page now under the overlay come through it. */
  const settle = () => {
    cover.style.visibility = "";
    void overlay.animate([{ opacity: 1 }, { opacity: 0 }], { duration: reduced ? 300 : 900, easing: "ease", fill: "forwards" }).finished.then(undo, undo);
  };

  if (reduced) {
    overlay.append(floodLayer);
    document.body.append(overlay);
    const fade = floodLayer.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 450,
      easing: "linear",
      fill: "forwards",
    });
    return { done: fade.finished.then(() => undefined), undo, settle };
  }

  // A copy of the whole cover keeps the frame's container-relative sizes intact.
  const rect = cover.getBoundingClientRect();
  const copy = cover.cloneNode(true) as HTMLElement;
  Object.assign(copy.style, {
    position: "absolute",
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    margin: "0",
    overflow: "visible",
    background: "transparent",
    boxShadow: "none",
  });
  overlay.append(copy, floodLayer);
  document.body.append(overlay);
  cover.style.visibility = "hidden";

  const part = (name: string) => copy.querySelector<HTMLElement>(`[data-part="${name}"]`);
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const animations: Animation[] = [];

  const picture = part("picture");
  if (picture) {
    const p = picture.getBoundingClientRect();
    const scale = Math.max(vw / p.width, vh / p.height);
    const dx = vw / 2 - (p.left + p.width / 2);
    const dy = vh / 2 - (p.top + p.height / 2);
    picture.style.zIndex = "1";
    animations.push(
      picture.animate(
        [{ transform: "none" }, { transform: `translate(${dx}px, ${dy}px) scale(${scale})` }],
        { duration: GROW, easing: "cubic-bezier(0.7, 0, 0.2, 1)", fill: "forwards" },
      ),
    );
  }

  const slide = (name: string, toY: number) => {
    const el = part(name);
    if (!el) return;
    Object.assign(el.style, { position: "relative", zIndex: "2", background: "var(--band)" });
    animations.push(
      el.animate([{ transform: "none" }, { transform: `translateY(${toY}px)` }], {
        duration: GROW * 0.8,
        easing: EASE_OUT,
        fill: "forwards",
      }),
    );
  };
  slide("top", -(rect.top + rect.height * 0.25));
  slide("thread", -(rect.top + rect.height * 0.25));
  slide("bottom", vh - rect.top + 40);

  animations.push(
    floodLayer.animate([{ opacity: 0 }, { opacity: 1 }], {
      delay: FLOOD_AT,
      duration: FLOOD,
      easing: EASE_OUT,
      fill: "forwards",
    }),
  );

  return { done: Promise.all(animations.map((a) => a.finished)).then(() => undefined), undo, settle };
}
