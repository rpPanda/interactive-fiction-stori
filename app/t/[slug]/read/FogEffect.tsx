"use client";

import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import type { WaitingEffectProps } from "./WaitingEffect";
import styles from "./waiting-type.module.css";

type WipePoint = { x: number; y: number; at: number };

export function FogEffect({ imageRef, imageSrc, activateRef, paused, reducedMotion }: WaitingEffectProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawRef = useRef<() => void>(() => {});
  const wipes = useRef<WipePoint[]>([]);
  const lastWipe = useRef<WipePoint | null>(null);
  const drawingPointer = useRef<number | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    const colors = getComputedStyle(canvas.parentElement!);
    const paper = colors.getPropertyValue("--wait-paper").trim();
    const ink = colors.getPropertyValue("--wait-ink").trim();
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
    let expiryTimer: number | undefined;
    let width = 0;
    let height = 0;
    let pixelRatio = 1;
    const now = () => performance.now();
    const drawCover = (target: CanvasRenderingContext2D, source: HTMLImageElement) => {
      const scale = Math.max(width / source.naturalWidth, height / source.naturalHeight);
      const drawnWidth = source.naturalWidth * scale;
      const drawnHeight = source.naturalHeight * scale;
      target.drawImage(source, (width - drawnWidth) / 2, (height - drawnHeight) / 2, drawnWidth, drawnHeight);
    };
    const scheduleExpiry = (points: WipePoint[]) => {
      if (expiryTimer !== undefined) window.clearTimeout(expiryTimer);
      expiryTimer = undefined;
      if ((!paused && !reducedMotion) || points.length === 0) return;
      const expiresAt = Math.min(...points.map((point) => point.at + 8500));
      expiryTimer = window.setTimeout(() => {
        expiryTimer = undefined;
        drawRef.current();
      }, Math.max(0, expiresAt - now()));
    };
    const resize = () => {
      const bounds = canvas.getBoundingClientRect();
      pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      width = bounds.width;
      height = bounds.height;
      for (const surface of [canvas, artCanvas, fogCanvas, maskCanvas, revealCanvas]) {
        surface.width = Math.round(width * pixelRatio);
        surface.height = Math.round(height * pixelRatio);
      }
      for (const drawingContext of [context, artContext, fogContext, maskContext, revealContext]) {
        drawingContext.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      }
      const source = imageRef.current;
      artContext.clearRect(0, 0, width, height);
      fogContext.clearRect(0, 0, width, height);
      if (source?.complete && source.naturalWidth) {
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
      const time = now();
      const source = imageRef.current;
      context.clearRect(0, 0, width, height);
      if (source?.complete && source.naturalWidth) context.drawImage(fogCanvas, 0, 0, width, height);
      context.globalAlpha = 0.7;
      context.fillStyle = paper;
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
        mist.addColorStop(0, paper);
        mist.addColorStop(1, "transparent");
        context.globalAlpha = 0.18;
        context.fillStyle = mist;
        context.fillRect(0, 0, width, height);
      }
      context.globalAlpha = 1;
      context.restore();

      if (!reducedMotion && !paused) {
        context.strokeStyle = ink;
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
        const life = paused || reducedMotion ? 1 : Math.max(0, 1 - (time - point.at) / 8500);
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
      scheduleExpiry(stillVisible);
    };
    const animate = () => {
      frame = 0;
      drawFrame();
      if (!paused && !reducedMotion) frame = requestAnimationFrame(animate);
    };
    const activate = () => {
      const bounds = canvas.getBoundingClientRect();
      wipeAt(bounds.left + bounds.width * 0.5, bounds.top + bounds.height * 0.53);
    };
    const resizeObserver = new ResizeObserver(resize);
    const source = imageRef.current;
    source?.addEventListener("load", resize);
    resizeObserver.observe(canvas);
    drawRef.current = drawFrame;
    activateRef.current = activate;
    resize();
    if (!paused && !reducedMotion) frame = requestAnimationFrame(animate);
    return () => {
      source?.removeEventListener("load", resize);
      resizeObserver.disconnect();
      cancelAnimationFrame(frame);
      if (expiryTimer !== undefined) window.clearTimeout(expiryTimer);
      drawRef.current = () => {};
      if (activateRef.current === activate) activateRef.current = null;
    };
  }, [activateRef, imageRef, imageSrc, paused, reducedMotion]);

  function wipeAt(clientX: number, clientY: number) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const bounds = canvas.getBoundingClientRect();
    const point = {
      x: Math.max(0, Math.min(bounds.width, clientX - bounds.left)),
      y: Math.max(0, Math.min(bounds.height, clientY - bounds.top)),
      at: performance.now(),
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
    />
  );
}
