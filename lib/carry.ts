import { calm } from "./motion";

// One book, carried from page to page: the cover pressed on a shelf is the cover that lands on the back-cover page, and a finished
// book's spine is the spine that lands on the shelf. A copy crosses on a layer over both pages, so the journey never holds up the
// page: if the book is not there when the next page is, or is late, the copy fades and the page stands as it is.

const LATE = 5000;
const FLIGHT = 620;
const EASE = "cubic-bezier(0.16, 1, 0.3, 1)";

/** The first of these that is on the page being shown: a page just left can stay in the document, hidden. */
export function showing(selector: string): HTMLElement | null {
  return [...document.querySelectorAll<HTMLElement>(selector)].find((el) => el.getClientRects().length > 0) ?? null;
}

/** The cover standing on a title's own page. */
export const frontCover = () => showing("[data-front] [data-book]");

let drop: (() => void) | null = null;

/** Lifts a copy of `from` now, and sets it down on `find()` once `path` is the page being shown. `landing` runs as it starts to come down. */
export function carry(from: HTMLElement, path: string, find: () => HTMLElement | null, landing?: (to: HTMLElement) => void): void {
  drop?.();
  if (calm()) return;
  const start = from.getBoundingClientRect();
  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  layer.inert = true;
  Object.assign(layer.style, { position: "fixed", inset: "0", zIndex: "90", pointerEvents: "none", perspective: "90rem" });
  const copy = from.cloneNode(true) as HTMLElement;
  const place = (r: DOMRect) => Object.assign(copy.style, { position: "absolute", margin: "0", transform: "none", left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, transformOrigin: "0 0" });
  place(start);
  layer.append(copy);
  document.body.append(layer);
  from.style.visibility = "hidden";
  const lifted = "translate(0, -0.625rem) scale(1.02)";
  copy.animate([{ transform: "none" }, { transform: lifted }], { duration: 260, easing: EASE, fill: "forwards" });

  let target: HTMLElement | null = null;
  const watch = new MutationObserver(look);
  const late = window.setTimeout(() => void fade(), LATE);
  function end() {
    watch.disconnect();
    window.clearTimeout(late);
    layer.remove();
    from.style.visibility = "";
    if (target) target.style.visibility = "";
    if (drop === end) drop = null;
  }
  drop = end;
  async function fade() {
    if (target) target.style.visibility = "";
    await layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: "forwards" }).finished.catch(() => {});
    end();
  }
  function look() {
    if (target || window.location.pathname !== path) return;
    const to = find();
    if (!to || to === from) return;
    target = to;
    watch.disconnect();
    window.clearTimeout(late);
    to.style.visibility = "hidden";
    // By the next frame the new page has taken its scroll position.
    requestAnimationFrame(async () => {
      if (drop !== end) return;
      landing?.(to);
      const rest = to.getBoundingClientRect();
      const scale = start.width / rest.width;
      place(rest);
      // The place itself can still move, as the page around it fills in or is scrolled.
      const follow = () => {
        if (drop !== end) return;
        const now = to.getBoundingClientRect();
        layer.style.translate = `${now.left - rest.left}px ${now.top - rest.top}px`;
        requestAnimationFrame(follow);
      };
      follow();
      await copy
        .animate(
          [
            { transform: `translate(${start.left - rest.left}px, ${start.top - rest.top - 10}px) scale(${scale * 1.02}, ${(start.height / rest.height) * 1.02})` },
            { transform: `translate(${(start.left - rest.left) * 0.3}px, ${(start.top - rest.top) * 0.3 - 14}px) rotateY(-14deg) scale(${1 + (scale - 1) * 0.3})`, offset: 0.4 },
            { transform: "none" },
          ],
          { duration: FLIGHT, easing: EASE, fill: "forwards" },
        )
        .finished.catch(() => {});
      if (drop === end) await fade();
    });
  }
  watch.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "hidden"] });
}

/** The back of the book comes round from behind the cover as the cover lands. */
export function turnBack(cover: HTMLElement): void {
  const back = cover.closest("[data-front]")?.nextElementSibling as HTMLElement | null;
  if (!back) return;
  const beside = back.getBoundingClientRect().left >= cover.getBoundingClientRect().right - 4;
  back.style.transformOrigin = beside ? "0 50%" : "50% 0";
  back.animate(
    beside
      ? [{ transform: "perspective(110rem) rotateY(-90deg)", filter: "brightness(0.7)", opacity: 0 }, { opacity: 1, offset: 0.08 }, { transform: "perspective(110rem) rotateY(0deg)", filter: "none" }]
      : [{ transform: "translateY(-5rem)", opacity: 0 }, { transform: "none", opacity: 1 }],
    { delay: 160, duration: 720, easing: EASE, fill: "backwards" },
  );
}
