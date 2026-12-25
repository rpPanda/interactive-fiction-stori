"use client";

import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import type { WaitingEffectProps } from "./WaitingEffect";
import styles from "./waiting-type.module.css";

type WipePoint = { x: number; y: number; at: number };

// Wipes expire only while motion runs, so a frozen history must be capped. 1024 holds 8.5 s of one point per pointer
// event at 120 Hz, so a stroke at that rate is never trimmed before it expires.
export const MAX_WIPE_POINTS = 1024;

export function keepNewestWipes(points: WipePoint[]) {
  return points.length > MAX_WIPE_POINTS ? points.slice(-MAX_WIPE_POINTS) : points;
}

export function hasCanvasArea(width: number, height: number) {
  return width > 0 && height > 0;
}

/** A frame loop runs only while the scene can be seen and the reader has not paused it or asked for less motion. */
export function frameLoopRuns(state: { hidden: boolean; onScreen: boolean; obscured: boolean; paused: boolean; reducedMotion: boolean }) {
  return !state.hidden && state.onScreen && !state.obscured && !state.paused && !state.reducedMotion;
}

type Motion = { elapsed: number; since: number | null };

// Wipes fade on the time the scene has spent moving, so pausing or hiding the scene freezes them.
export function motionNow(motion: Motion) {
  return motion.elapsed + (motion.since === null ? 0 : performance.now() - motion.since);
}

export function setMotion(motion: Motion, moving: boolean) {
  if (moving && motion.since === null) motion.since = performance.now();
  if (!moving && motion.since !== null) {
    motion.elapsed += performance.now() - motion.since;
    motion.since = null;
  }
}

const OPEN_MODAL = "dialog[open], [aria-modal='true']";
const MODAL_NODE = "dialog, [aria-modal='true']";

// An open dialog or aria-modal element that does not hold the scene covers it. The journal's wide-screen leaf is an open
// dialog that is not modal, so it covers nothing. Where `:modal` is unsupported, every open dialog counts as covering.
function coversScene(modal: Element, scene: Element) {
  if (modal.contains(scene)) return false;
  if (modal.getAttribute("aria-modal") === "true") return true;
  try {
    return modal.matches(":modal");
  } catch {
    return true;
  }
}

function coveredByModal(scene: Element) {
  return Array.from(document.querySelectorAll(OPEN_MODAL)).some((modal) => coversScene(modal, scene));
}

// Only attribute changes and nodes that are, or hold, a dialog or aria-modal element can change what covers the scene.
function touchesModal(record: MutationRecord) {
  if (record.type === "attributes") return true;
  return [...record.addedNodes, ...record.removedNodes].some(
    (node) => node instanceof Element && (node.matches(MODAL_NODE) || node.querySelector(MODAL_NODE) !== null),
  );
}

/** Calls `onChange` whenever the scene's loop may start or must stop. After the returned cleanup, no observer reports again. */
export function watchFrameLoop(scene: Element, { paused, reducedMotion }: Pick<WaitingEffectProps, "paused" | "reducedMotion">, onChange: (run: boolean) => void) {
  let live = true;
  let hidden = document.visibilityState === "hidden";
  let onScreen = false;
  let obscured = coveredByModal(scene);
  const report = () => {
    if (live) onChange(frameLoopRuns({ hidden, onScreen, obscured, paused, reducedMotion }));
  };
  const onVisibility = () => {
    hidden = document.visibilityState === "hidden";
    report();
  };
  const intersection = new IntersectionObserver(([entry]) => {
    onScreen = entry?.isIntersecting ?? false;
    report();
  });
  const modals = new MutationObserver((records) => {
    if (!records.some(touchesModal)) return;
    obscured = coveredByModal(scene);
    report();
  });
  document.addEventListener("visibilitychange", onVisibility);
  intersection.observe(scene);
  modals.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["open", "aria-modal"] });
  report();
  return () => {
    live = false;
    document.removeEventListener("visibilitychange", onVisibility);
    intersection.disconnect();
    modals.disconnect();
  };
}

let probe: CanvasRenderingContext2D | undefined;

/** A CSS colour as "r, g, b", read back through a canvas, so every canvas takes it inside rgb() or rgba() with any alpha. */
function channels(colour: string) {
  probe ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = colour;
  probe.fillRect(0, 0, 1, 1);
  const [r, g, b] = probe.getImageData(0, 0, 1, 1).data;
  return `${r}, ${g}, ${b}`;
}

/** The scene's light and dark as the page has them now, as "r, g, b". They swap with the night setting and the kit, so a change re-reads them; a paint uses the last reading. */
export function sceneColours(scene: Element) {
  const style = getComputedStyle(scene);
  return { light: channels(style.getPropertyValue("--wait-light").trim()), dark: channels(style.getPropertyValue("--wait-dark").trim()) };
}

/** Calls `onChange` when an ancestor's attributes change (the night setting, a kit) or the device's colour scheme does, so a scene on screen re-reads its colours and repaints. */
export function watchSceneColours(scene: Element, onChange: () => void) {
  const observer = new MutationObserver(onChange);
  for (let node = scene.parentElement; node; node = node.parentElement) observer.observe(node, { attributes: true });
  const scheme = window.matchMedia("(prefers-color-scheme: dark)");
  scheme.addEventListener("change", onChange);
  return () => {
    observer.disconnect();
    scheme.removeEventListener("change", onChange);
  };
}

export function FogEffect({ imageRef, imageSrc, activateRef, onActivationAvailabilityChange, paused, reducedMotion }: WaitingEffectProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawRef = useRef<() => void>(() => {});
  const wipes = useRef<WipePoint[]>([]);
  const lastWipe = useRef<WipePoint | null>(null);
  const drawingPointer = useRef<number | null>(null);
  const motion = useRef<Motion>({ elapsed: 0, since: null });

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) {
      onActivationAvailabilityChange?.(false);
      return;
    }

    const artCanvas = document.createElement("canvas");
    const fogCanvas = document.createElement("canvas");
    const maskCanvas = document.createElement("canvas");
    const revealCanvas = document.createElement("canvas");
    const artContext = artCanvas.getContext("2d");
    const fogContext = fogCanvas.getContext("2d");
    const maskContext = maskCanvas.getContext("2d");
    const revealContext = revealCanvas.getContext("2d");
    if (!artContext || !fogContext || !maskContext || !revealContext) return;

    let frame = 0;
    let width = 0;
    let height = 0;
    let pixelRatio = 1;
    let colours = sceneColours(canvas);
    const drawCover = (target: CanvasRenderingContext2D, source: HTMLImageElement) => {
      const scale = Math.max(width / source.naturalWidth, height / source.naturalHeight);
      const drawnWidth = source.naturalWidth * scale;
      const drawnHeight = source.naturalHeight * scale;
      target.drawImage(source, (width - drawnWidth) / 2, (height - drawnHeight) / 2, drawnWidth, drawnHeight);
    };
    const resize = () => {
      const bounds = canvas.getBoundingClientRect();
      pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      width = bounds.width;
      height = bounds.height;
      if (!hasCanvasArea(width, height)) {
        onActivationAvailabilityChange?.(false);
        setRunning(false);
        return;
      }
      for (const surface of [canvas, artCanvas, fogCanvas, maskCanvas, revealCanvas]) {
        surface.width = Math.round(width * pixelRatio);
        surface.height = Math.round(height * pixelRatio);
      }
      for (const drawingContext of [context, artContext, fogContext, maskContext, revealContext]) {
        drawingContext.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      }
      const source = imageRef.current;
      const hasArt = Boolean(source?.complete && source.naturalWidth);
      onActivationAvailabilityChange?.(hasArt);
      artContext.clearRect(0, 0, width, height);
      fogContext.clearRect(0, 0, width, height);
      if (hasArt && source) {
        drawCover(artContext, source);
        fogContext.save();
        fogContext.filter = "blur(6px) saturate(.58) brightness(1.08)";
        fogContext.drawImage(artCanvas, 0, 0, width, height);
        fogContext.restore();
      }
      drawRef.current();
    };
    const drawFrame = () => {
      if (!width || !height) return;
      const time = motionNow(motion.current);
      const { light, dark } = colours;
      const source = imageRef.current;
      context.clearRect(0, 0, width, height);
      if (source?.complete && source.naturalWidth) context.drawImage(fogCanvas, 0, 0, width, height);
      context.globalAlpha = 0.7;
      context.fillStyle = `rgb(${light})`;
      context.fillRect(0, 0, width, height);
      context.globalAlpha = 1;
      context.save();
      context.globalCompositeOperation = "screen";
      for (let i = 0; i < 4; i += 1) {
        const drift = reducedMotion || paused ? 0 : time / (24000 + i * 4200);
        const x = width * (0.15 + i * 0.26) + Math.sin(drift + i) * width * 0.14;
        const y = height * (0.2 + (i % 3) * 0.31) + Math.cos(drift * 0.8 + i) * height * 0.08;
        const radius = Math.max(width, height) * (0.36 + (i % 2) * 0.12);
        const mist = context.createRadialGradient(x, y, 0, x, y, radius);
        mist.addColorStop(0, `rgb(${light})`);
        mist.addColorStop(1, "transparent");
        context.globalAlpha = 0.18;
        context.fillStyle = mist;
        context.fillRect(0, 0, width, height);
      }
      context.globalAlpha = 1;
      context.restore();

      if (!reducedMotion && !paused) {
        context.strokeStyle = `rgb(${dark})`;
        context.globalAlpha = 0.22;
        context.lineWidth = 1;
        for (let i = 0; i < 42; i += 1) {
          const x = (i * 67) % Math.max(width, 1);
          const y = ((i * 83 + (time * 0.045) % Math.max(height, 1)) % Math.max(height, 1));
          context.beginPath();
          context.moveTo(x, y);
          context.lineTo(x - 3, y + 13);
          context.stroke();
        }
        context.globalAlpha = 1;
      }

      const stillVisible = wipes.current.filter((point) => time - point.at < 8500);
      wipes.current = stillVisible;
      maskContext.clearRect(0, 0, width, height);
      revealContext.clearRect(0, 0, width, height);
      for (const point of stillVisible) {
        const life = reducedMotion ? 1 : Math.max(0, 1 - (time - point.at) / 8500);
        const edge = 72;
        const brush = maskContext.createRadialGradient(point.x, point.y, 0, point.x, point.y, edge);
        brush.addColorStop(0, `rgba(255, 255, 255, ${life})`);
        brush.addColorStop(0.72, `rgba(255, 255, 255, ${0.96 * life})`);
        brush.addColorStop(1, "rgba(255, 255, 255, 0)");
        maskContext.fillStyle = brush;
        maskContext.beginPath();
        maskContext.arc(point.x, point.y, edge, 0, Math.PI * 2);
        maskContext.fill();
      }
      if (source?.complete && source.naturalWidth && stillVisible.length) {
        revealContext.drawImage(artCanvas, 0, 0, width, height);
        revealContext.globalCompositeOperation = "destination-in";
        revealContext.drawImage(maskCanvas, 0, 0, width, height);
        revealContext.globalCompositeOperation = "source-over";
        context.drawImage(revealCanvas, 0, 0, width, height);
      }
    };
    const refresh = () => {
      colours = sceneColours(canvas);
      drawFrame();
    };
    const tick = () => {
      drawFrame();
      frame = requestAnimationFrame(tick);
    };
    const setRunning = (run: boolean) => {
      setMotion(motion.current, run);
      if (run && hasCanvasArea(width, height) && !frame) frame = requestAnimationFrame(tick);
      if (!run && frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
    };
    const activate = () => {
      if (!hasCanvasArea(width, height)) return;
      const bounds = canvas.getBoundingClientRect();
      wipeAt(bounds.left + bounds.width * 0.5, bounds.top + bounds.height * 0.53);
    };
    const resizeObserver = new ResizeObserver(resize);
    const source = imageRef.current;
    let mounted = true;
    source?.addEventListener("load", resize);
    source?.decode().then(() => {
      if (mounted) resize();
    }, () => {});
    resizeObserver.observe(canvas);
    drawRef.current = drawFrame;
    activateRef.current = activate;
    resize();
    const stopWatching = watchFrameLoop(canvas, { paused, reducedMotion }, setRunning);
    const stopColours = watchSceneColours(canvas, refresh);
    return () => {
      mounted = false;
      stopWatching();
      stopColours();
      source?.removeEventListener("load", resize);
      resizeObserver.disconnect();
      cancelAnimationFrame(frame);
      drawRef.current = () => {};
      if (activateRef.current === activate) activateRef.current = null;
      onActivationAvailabilityChange?.(true);
    };
  }, [activateRef, imageRef, imageSrc, onActivationAvailabilityChange, paused, reducedMotion]);

  useEffect(() => {
    const release = () => {
      drawingPointer.current = null;
      lastWipe.current = null;
    };
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("blur", release);
      release();
    };
  }, []);

  function wipeAt(clientX: number, clientY: number) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const bounds = canvas.getBoundingClientRect();
    if (!hasCanvasArea(bounds.width, bounds.height)) return;
    const point = {
      x: Math.max(0, Math.min(bounds.width, clientX - bounds.left)),
      y: Math.max(0, Math.min(bounds.height, clientY - bounds.top)),
      at: motionNow(motion.current),
    };
    const previous = drawingPointer.current !== null ? lastWipe.current : null;
    const distance = previous ? Math.hypot(point.x - previous.x, point.y - previous.y) : 0;
    const steps = Math.max(1, Math.ceil(distance / 30));
    for (let step = 1; step <= steps; step += 1) {
      const progress = step / steps;
      wipes.current.push(previous
        ? { x: previous.x + (point.x - previous.x) * progress, y: previous.y + (point.y - previous.y) * progress, at: point.at }
        : point);
    }
    wipes.current = keepNewestWipes(wipes.current);
    lastWipe.current = drawingPointer.current !== null ? point : null;
    drawRef.current();
  }

  function endWipe(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (drawingPointer.current !== event.pointerId) return;
    drawingPointer.current = null;
    lastWipe.current = null;
  }

  return (
    <canvas
      ref={canvasRef}
      className={styles.fog}
      aria-hidden="true"
      onPointerDown={(event) => {
        if (drawingPointer.current !== null) return;
        drawingPointer.current = event.pointerId;
        lastWipe.current = null;
        event.currentTarget.setPointerCapture(event.pointerId);
        wipeAt(event.clientX, event.clientY);
      }}
      onPointerMove={(event) => {
        if (drawingPointer.current === event.pointerId) wipeAt(event.clientX, event.clientY);
      }}
      onPointerUp={endWipe}
      onPointerCancel={endWipe}
      onLostPointerCapture={endWipe}
    />
  );
}
