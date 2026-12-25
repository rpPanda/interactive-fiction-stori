"use client";

import { useEffect, useRef, useState } from "react";
import type { WaitingEffectProps } from "./WaitingEffect";
import { watchFrameLoop } from "./FogEffect";
import styles from "./waiting-type.module.css";

// `height` is the wax in rem; every flame sits 1rem above it, and the wax stands clear of the pane label.
const CANDLES = [
  { name: "left", x: "16.667%", height: 4.5 },
  { name: "middle", x: "50%", height: 6.5 },
  { name: "right", x: "83.333%", height: 3.5 },
];
const BASE = 3.5;

export function CandleEffect({ imageSrc, activateRef, onActivationAvailabilityChange, paused, reducedMotion }: WaitingEffectProps) {
  const [lit, setLit] = useState(() => CANDLES.map(() => false));
  const [flickering, setFlickering] = useState(false);
  const scene = useRef<HTMLDivElement>(null);
  const light = (index: number) => setLit((current) => current.map((on, i) => on || i === index));

  useEffect(() => {
    onActivationAvailabilityChange?.(lit.some((on) => !on));
  }, [lit, onActivationAvailabilityChange]);

  useEffect(() => {
    const activate = () =>
      setLit((current) => {
        const next = current.indexOf(false);
        return current.map((on, i) => on || i === next);
      });
    activateRef.current = activate;
    return () => {
      if (activateRef.current === activate) activateRef.current = null;
      onActivationAvailabilityChange?.(true);
    };
  }, [activateRef, onActivationAvailabilityChange]);

  useEffect(() => {
    const element = scene.current;
    if (!element) return;
    return watchFrameLoop(element, { paused, reducedMotion }, setFlickering);
  }, [paused, reducedMotion]);

  const layer = { pointerEvents: "none" } as const;
  const fade = reducedMotion ? undefined : "opacity 700ms ease";

  return (
    <div ref={scene} className={styles.candleEffect}>
      <div className={styles.candleLayer} style={{ ...layer, background: "var(--wait-dark)", opacity: 0.55 }} />
      {CANDLES.map((candle, index) => {
        const centre = `${candle.x} calc(100% - ${BASE + candle.height + 1}rem)`;
        const mask = `radial-gradient(circle at ${centre}, #000 16rem, transparent 32rem)`;
        return (
          <div key={candle.name} className={styles.candleLayer} style={{ ...layer, opacity: lit[index] ? 1 : 0, transition: fade }}>
            {imageSrc ? (
              <div className={styles.candleLayer} style={{ ...layer, background: `url(${JSON.stringify(imageSrc)}) center / cover`, maskImage: mask, WebkitMaskImage: mask }} />
            ) : null}
            <div className={styles.candleLayer} style={{ ...layer, background: `radial-gradient(circle at ${centre}, rgb(255 176 82 / 0.58), rgb(255 138 76 / 0.32) 16rem, transparent 32rem)`, mixBlendMode: "screen" }} />
          </div>
        );
      })}
      <div className={styles.candleRegions}>
        {CANDLES.map((candle, index) => (
          <button
            key={candle.name}
            type="button"
            className={styles.candleRegion}
            aria-label={`Light the ${candle.name} candle`}
            aria-pressed={lit[index]}
            aria-disabled={lit[index]}
            onClick={() => light(index)}
            style={{ display: "flex", alignItems: "flex-end", justifyContent: "center", minWidth: 0, padding: `0 0 ${BASE}rem`, border: 0, background: "transparent", cursor: "pointer", touchAction: "manipulation", WebkitTapHighlightColor: "transparent" }}
          >
            <svg width="48" viewBox={`0 0 48 ${candle.height * 16 + 40}`} aria-hidden="true" style={{ width: "3rem", height: `${candle.height + 2.5}rem` }}>
              <rect x="13" y="40" width="22" height={candle.height * 16} rx="3" style={{ fill: "var(--wait-light)" }} />
              <path d="M24 41v-9" style={{ stroke: "var(--wait-dark)" }} strokeWidth="2.5" />
              {lit[index] ? (
                <g className={styles.candleFlame} style={{ animationPlayState: flickering ? "running" : "paused" }}>
                  <path d="M24 6C31 17 35 22 34 28a10 10 0 0 1-20 0C13 22 19 17 24 6Z" fill="#ffad42" />
                  <path d="M24 20c4 5 5 8 4 11a4.5 4.5 0 0 1-8 0c-1-3 1-6 4-11Z" fill="#fff3c4" />
                </g>
              ) : (
                <circle cx="24" cy="24" r="19" fill="none" style={{ stroke: "var(--wait-light)" }} strokeWidth="2" strokeDasharray="5 5" />
              )}
            </svg>
          </button>
        ))}
      </div>
    </div>
  );
}
