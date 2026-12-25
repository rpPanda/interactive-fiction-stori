"use client";

import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import type { WaitingEffectProps } from "./WaitingEffect";
import { hasCanvasArea, sceneColours, watchFrameLoop, watchSceneColours } from "./FogEffect";
import styles from "./waiting-type.module.css";

// Where the keyboard action carries the light, one press at a time, as fractions of the pane.
const PLACES = [
  { x: 0.5, y: 0.53 },
  { x: 0.27, y: 0.28 },
  { x: 0.73, y: 0.3 },
  { x: 0.73, y: 0.72 },
  { x: 0.27, y: 0.74 },
];
const shade = (channels: string, alpha: number) => `rgba(${channels}, ${alpha})`;
const warm = (alpha: number) => `rgba(255, 170, 72, ${alpha})`;

export function LanternEffect({ imageRef, imageSrc, activateRef, onActivationAvailabilityChange, paused, reducedMotion }: WaitingEffectProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawRef = useRef<() => void>(() => {});
  const lantern = useRef({ ...PLACES[0]!, lit: false, place: 0 });
  const draggingPointer = useRef<number | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) {
      onActivationAvailabilityChange?.(false);
      return;
    }
    const artCanvas = document.createElement("canvas");
    const artContext = artCanvas.getContext("2d");
    if (!artContext) return;

    let frame = 0;
    let width = 0;
    let height = 0;
    let colours = sceneColours(canvas);
    const glow = (x: number, y: number, radius: number, stops: [number, string][]) => {
      const gradient = context.createRadialGradient(x, y, 0, x, y, radius);
      for (const [offset, color] of stops) gradient.addColorStop(offset, color);
      context.fillStyle = gradient;
      context.fillRect(0, 0, width, height);
    };
    const drawLantern = (x: number, y: number, lit: boolean, flicker: number, light: string) => {
      context.save();
      context.translate(x, y);
      context.lineWidth = 2;
      context.strokeStyle = `rgb(${light})`;
      context.fillStyle = shade(light, lit ? 0.3 : 0.12);
      context.beginPath();
      context.arc(0, -19, 7, Math.PI, 0);
      context.moveTo(-11, -12);
      context.lineTo(11, -12);
      context.moveTo(-11, 16);
      context.lineTo(11, 16);
      context.stroke();
      context.beginPath();
      context.rect(-8, -12, 16, 28);
      context.fill();
      context.stroke();
      context.fillStyle = lit ? "#fff0b8" : warm(0.8);
      context.beginPath();
      context.ellipse(0, 6, lit ? 3.5 : 2, (lit ? 7 : 3) * flicker, 0, 0, Math.PI * 2);
      context.fill();
      context.restore();
    };
    const drawFrame = () => {
      if (!width || !height) return;
      const { light, dark } = colours;
      const { x: atX, y: atY, lit } = lantern.current;
      const x = atX * width;
      const y = atY * height;
      const time = performance.now();
      const flicker = paused || reducedMotion ? 1 : 1 + Math.sin(time / 170) * 0.025 + Math.sin(time / 67) * 0.012;
      const radius = (lit ? Math.min(200, Math.max(130, Math.min(width, height) * 0.46)) : 70) * flicker;

      context.clearRect(0, 0, width, height);
      context.drawImage(artCanvas, 0, 0, width, height);
      context.save();
      context.globalCompositeOperation = "soft-light";
      glow(x, y, radius, [[0, warm(0.85)], [1, warm(0)]]);
      context.restore();
      // The last colour stop carries on past the radius, so the rest of the pane stays dark.
      glow(x, y, radius, [[0, shade(dark, lit ? 0 : 0.55)], [0.5, shade(dark, lit ? 0.08 : 0.8)], [1, shade(dark, 0.95)]]);
      context.save();
      context.globalCompositeOperation = "screen";
      glow(x, y, radius * 0.6, [[0, warm(lit ? 0.22 : 0.18)], [1, warm(0)]]);
      context.restore();
      drawLantern(x, y, lit, flicker, light);
    };
    const resize = () => {
      const bounds = canvas.getBoundingClientRect();
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      width = bounds.width;
      height = bounds.height;
      if (!hasCanvasArea(width, height)) {
        onActivationAvailabilityChange?.(false);
        setRunning(false);
        return;
      }
      for (const surface of [canvas, artCanvas]) {
        surface.width = Math.round(width * pixelRatio);
        surface.height = Math.round(height * pixelRatio);
      }
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      artContext.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      const source = imageRef.current;
      if (source?.complete && source.naturalWidth) {
        const scale = Math.max(width / source.naturalWidth, height / source.naturalHeight);
        const drawnWidth = source.naturalWidth * scale;
        const drawnHeight = source.naturalHeight * scale;
        artContext.drawImage(source, (width - drawnWidth) / 2, (height - drawnHeight) / 2, drawnWidth, drawnHeight);
      }
      drawFrame();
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
      if (run && hasCanvasArea(width, height) && !frame) frame = requestAnimationFrame(tick);
      if (!run && frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
    };
    const activate = () => {
      if (!hasCanvasArea(width, height)) return;
      const current = lantern.current;
      const place = current.lit ? (current.place + 1) % PLACES.length : current.place;
      lantern.current = { ...(current.lit ? PLACES[place]! : current), lit: true, place };
      drawFrame();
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
      draggingPointer.current = null;
    };
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("blur", release);
      release();
    };
  }, []);

  function carryTo(event: ReactPointerEvent<HTMLCanvasElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    lantern.current = {
      ...lantern.current,
      x: Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)),
      y: Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height)),
      lit: true,
    };
    drawRef.current();
  }

  function setDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (draggingPointer.current === event.pointerId) draggingPointer.current = null;
  }

  return (
    <canvas
      ref={canvasRef}
      className={styles.fog}
      aria-hidden="true"
      onPointerDown={(event) => {
        if (draggingPointer.current !== null) return;
        draggingPointer.current = event.pointerId;
        event.currentTarget.setPointerCapture(event.pointerId);
        carryTo(event);
      }}
      onPointerMove={(event) => {
        if (draggingPointer.current === event.pointerId) carryTo(event);
      }}
      onPointerUp={setDown}
      onPointerCancel={setDown}
      onLostPointerCapture={setDown}
    />
  );
}
