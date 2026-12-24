"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import Image from "next/image";
import type { Genre } from "@/lib/catalogue";
import styles from "./waiting-type.module.css";

const GENRE_SCENES: Record<Genre, { src: string; alt: string }> = {
  mystery: { src: "/plates/hanway-street.webp", alt: "A fogbound London street, printed in blue-black and grey-green." },
  romance: { src: "/plates/meryton.webp", alt: "A village street in winter, printed in layered rose and black." },
  adventure: { src: "/plates/horseferry-road.webp", alt: "A gasworks yard at night, printed in blue-black and grey-green." },
};

type SceneImage = { src: string; alt: string; unoptimized?: boolean; placeName?: string };
type Wipe = { x: number; y: number; at: number };

/** A story's own picture behind a fogged pane, while its next words are set. */
export function WaitingType({
  ready,
  waiting = true,
  kind = "chapter",
  genre = "mystery",
  storyTitle,
  sceneImage,
  onContinue,
}: {
  ready: boolean;
  waiting?: boolean;
  kind?: "chapter" | "planning";
  genre?: Genre;
  storyTitle?: string;
  sceneImage?: SceneImage | null;
  onContinue?: () => void;
}) {
  const [dismissed, setDismissed] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawRef = useRef<() => void>(() => {});
  const wipes = useRef<Wipe[]>([]);
  const drawing = useRef(false);
  const image: SceneImage = sceneImage ?? GENRE_SCENES[genre];

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const colors = getComputedStyle(canvas.parentElement!);
    const paper = colors.getPropertyValue("--wait-paper").trim();
    const ink = colors.getPropertyValue("--wait-ink").trim();
    let frame = 0;
    let width = 0;
    let height = 0;
    const now = () => performance.now();
    const resize = () => {
      const bounds = canvas.getBoundingClientRect();
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      width = bounds.width;
      height = bounds.height;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      drawRef.current();
    };
    const drawFrame = () => {
      if (!width || !height) return;
      const time = now();
      context.clearRect(0, 0, width, height);
      context.globalAlpha = 0.42;
      context.fillStyle = paper;
      context.fillRect(0, 0, width, height);
      context.globalAlpha = 1;
      context.save();
      context.globalCompositeOperation = "screen";
      for (let i = 0; i < 4; i += 1) {
        const drift = reducedMotion.matches ? 0 : time / (24000 + i * 4200);
        const x = width * (0.15 + i * 0.26) + Math.sin(drift + i) * width * 0.14;
        const y = height * (0.2 + (i % 3) * 0.31) + Math.cos(drift * 0.8 + i) * height * 0.08;
        const radius = Math.max(width, height) * (0.36 + (i % 2) * 0.12);
        const mist = context.createRadialGradient(x, y, 0, x, y, radius);
        mist.addColorStop(0, paper);
        mist.addColorStop(1, "transparent");
        context.globalAlpha = 0.2;
        context.fillStyle = mist;
        context.fillRect(0, 0, width, height);
      }
      context.globalAlpha = 1;
      context.restore();

      if (!reducedMotion.matches) {
        context.strokeStyle = ink;
        context.globalAlpha = 0.22;
        context.lineWidth = 1;
        for (let i = 0; i < 42; i += 1) {
          const x = ((i * 67) % Math.max(width, 1));
          const y = ((i * 83 + (time * 0.045) % Math.max(height, 1)) % Math.max(height, 1));
          context.beginPath();
          context.moveTo(x, y);
          context.lineTo(x - 3, y + 13);
          context.stroke();
        }
        context.globalAlpha = 1;
      }

      context.globalCompositeOperation = "destination-out";
      wipes.current = wipes.current.filter((wipe) => time - wipe.at < 7600);
      for (const wipe of wipes.current) {
        const life = Math.max(0, 1 - (time - wipe.at) / 7600);
        const radius = 50 + life * 7;
        const clear = context.createRadialGradient(wipe.x, wipe.y, 0, wipe.x, wipe.y, radius);
        clear.addColorStop(0, `rgba(0, 0, 0, ${0.9 * life})`);
        clear.addColorStop(0.68, `rgba(0, 0, 0, ${0.62 * life})`);
        clear.addColorStop(1, "rgba(0, 0, 0, 0)");
        context.fillStyle = clear;
        context.fillRect(wipe.x - radius, wipe.y - radius, radius * 2, radius * 2);
      }
      context.globalCompositeOperation = "source-over";
    };
    const animate = () => {
      drawFrame();
      if (!reducedMotion.matches) frame = requestAnimationFrame(animate);
    };
    const syncMotion = () => {
      if (reducedMotion.matches) {
        cancelAnimationFrame(frame);
        frame = 0;
        drawFrame();
      } else if (!frame) {
        frame = requestAnimationFrame(animate);
      }
    };
    drawRef.current = drawFrame;
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    reducedMotion.addEventListener("change", syncMotion);
    resize();
    if (!reducedMotion.matches) frame = requestAnimationFrame(animate);
    return () => {
      observer.disconnect();
      reducedMotion.removeEventListener("change", syncMotion);
      cancelAnimationFrame(frame);
      drawRef.current = () => {};
    };
  }, []);

  if (dismissed || !waiting) return null;

  function wipeAt(clientX: number, clientY: number) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const bounds = canvas.getBoundingClientRect();
    wipes.current.push({
      x: Math.max(0, Math.min(bounds.width, clientX - bounds.left)),
      y: Math.max(0, Math.min(bounds.height, clientY - bounds.top)),
      at: performance.now(),
    });
    wipes.current = wipes.current.slice(-16);
    drawRef.current();
  }

  function moveWipe(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (drawing.current) wipeAt(event.clientX, event.clientY);
  }

  return (
    <section className={styles.wait} data-genre={genre} aria-label={kind === "planning" ? "Story planning scene" : "Chapter waiting scene"}>
      <div className={styles.heading}>
        <p className={styles.caption}>
          {kind === "planning"
            ? "A little room while your story takes shape."
            : ready
              ? "New words are here."
              : "A little room while the next words are set."}
        </p>
        {storyTitle ? <p className={styles.storyTitle}>{storyTitle}</p> : null}
        {sceneImage?.placeName ? <p className={styles.place}>Looking back at {sceneImage.placeName}</p> : null}
      </div>
      <div className={styles.scene}>
        <Image className={styles.picture} src={image.src} alt={image.alt} fill sizes="(max-width: 700px) 100vw, 40rem" unoptimized={image.unoptimized} />
        <canvas
          ref={canvasRef}
          className={styles.fog}
          aria-hidden="true"
          onPointerDown={(event) => {
            drawing.current = true;
            event.currentTarget.setPointerCapture(event.pointerId);
            wipeAt(event.clientX, event.clientY);
          }}
          onPointerMove={moveWipe}
          onPointerUp={() => { drawing.current = false; }}
          onPointerCancel={() => { drawing.current = false; }}
        />
        <span className={styles.sceneRule} aria-hidden="true" />
        <span className={styles.paneLabel} aria-hidden="true">A view through the mist</span>
      </div>
      <div className={styles.controls}>
        <button
          type="button"
          className={styles.wipe}
          onClick={() => {
            const canvas = canvasRef.current;
            if (!canvas) return;
            const bounds = canvas.getBoundingClientRect();
            wipeAt(bounds.left + bounds.width * 0.5, bounds.top + bounds.height * 0.53);
          }}
        >
          Wipe the window
        </button>
        {ready && onContinue ? (
          <button
            type="button"
            className={styles.return}
            onClick={() => {
              setDismissed(true);
              onContinue();
            }}
          >
            Return to the chapter
          </button>
        ) : (
          <p className={styles.hint}>Drag a finger or pointer across the glass.</p>
        )}
      </div>
    </section>
  );
}
