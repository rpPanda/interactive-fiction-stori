import { calm } from "./motion";

const TIME = 720;
const ease = (p: number) => 1 - (1 - p) ** 4;

/**
 * The pressed words lift off the list and settle where the page sets them. `find` gives that place on every frame, because the page is
 * scrolling to it and the engine's wording may replace the label on the way. The words themselves are on the page from the start.
 */
export function setLine(label: HTMLElement, find: () => HTMLElement | null): void {
  if (calm()) return;
  const from = label.getBoundingClientRect();
  const type = getComputedStyle(label);
  // Read now: the list is gone by the first frame, and its styles with it.
  const size0 = parseFloat(type.fontSize);
  // It passes over the next chapter's heading, so it carries the page's own ground behind it.
  let sheet = label.closest("button")?.parentElement ?? null;
  while (sheet && getComputedStyle(sheet).backgroundColor === "rgba(0, 0, 0, 0)") sheet = sheet.parentElement;
  const ground = sheet ? getComputedStyle(sheet).backgroundColor : "transparent";
  const line = document.createElement("p");
  line.setAttribute("aria-hidden", "true");
  line.textContent = label.textContent;
  Object.assign(line.style, {
    position: "fixed",
    zIndex: "80",
    left: "0",
    top: "0",
    width: `${Math.ceil(from.width) + 1}px`,
    margin: "0",
    pointerEvents: "none",
    transformOrigin: "0 0",
    color: type.color,
    background: ground,
    fontFamily: type.fontFamily,
    fontSize: type.fontSize,
    fontWeight: type.fontWeight,
    lineHeight: type.lineHeight,
    letterSpacing: type.letterSpacing,
    transform: `translate(${from.left}px, ${from.top}px)`,
  });
  document.body.append(line);
  let place: HTMLElement | null = null;
  const began = performance.now();
  const frame = (now: number) => {
    const p = Math.min(1, Math.max(0, (now - began) / TIME));
    const at = find();
    if (at && at !== place) {
      place = at;
      at.animate([{ opacity: 0 }, { opacity: 0, offset: 0.68 }, { opacity: 1 }], { duration: Math.max(1, TIME - (now - began)) });
    }
    if (p === 1 || (place ? !place.isConnected : p > 0.4)) return line.remove();
    if (place) {
      const to = place.getBoundingClientRect();
      const k = ease(p);
      const size = 1 + (parseFloat(getComputedStyle(place).fontSize) / size0 - 1) * k;
      const lift = Math.sin(Math.PI * Math.min(1, p * 1.6)) * -8;
      line.style.transform = `translate(${from.left + (to.left - from.left) * k}px, ${from.top + (to.top - from.top) * k + lift}px) scale(${size})`;
      line.style.opacity = String(Math.min(1, Math.max(0, (0.84 - p) / 0.2)));
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
