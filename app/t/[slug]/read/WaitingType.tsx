"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import type { Genre } from "@/lib/catalogue";
import { WAITING_EFFECT_COPY, WaitingEffect, waitingEffectFor } from "./WaitingEffect";
import styles from "./waiting-type.module.css";

type SceneImage = { src: string; alt: string; unoptimized?: boolean; placeName?: string };

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeToReducedMotion(onChange: () => void) {
  const preference = window.matchMedia(REDUCED_MOTION_QUERY);
  preference.addEventListener("change", onChange);
  return () => preference.removeEventListener("change", onChange);
}

function getReducedMotionSnapshot() {
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

function getReducedMotionServerSnapshot() {
  return false;
}

/** Shared story art, status, controls, and hand-off for the reader's waiting scene. */
export function WaitingType({
  ready,
  active = true,
  kind = "chapter",
  genre = "mystery",
  storyTitle,
  sceneImage,
  onContinue,
}: {
  ready: boolean;
  active?: boolean;
  kind?: "chapter" | "planning";
  genre?: Genre;
  storyTitle?: string;
  sceneImage?: SceneImage | null;
  onContinue?: () => void;
}) {
  const [dismissed, setDismissed] = useState(false);
  const [paused, setPaused] = useState(false);
  const [activationAvailable, setActivationAvailable] = useState(true);
  const reducedMotion = useSyncExternalStore(
    subscribeToReducedMotion,
    getReducedMotionSnapshot,
    getReducedMotionServerSnapshot,
  );
  const imageRef = useRef<HTMLImageElement>(null);
  const activateRef = useRef<(() => void) | null>(null);
  const image = sceneImage ?? null;
  const effectKind = waitingEffectFor(genre);
  const copy = WAITING_EFFECT_COPY[effectKind];

  if (dismissed || !active) return null;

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
        {image?.placeName ? <p className={styles.place}>Looking back at {image.placeName}</p> : null}
      </div>
      <div className={styles.scene}>
        {image ? <Image ref={imageRef} className={styles.picture} src={image.src} alt={image.alt} fill sizes="(max-width: 700px) 100vw, 40rem" unoptimized={image.unoptimized ?? true} /> : null}
        <WaitingEffect
          kind={effectKind}
          imageRef={imageRef}
          imageSrc={image?.src ?? null}
          activateRef={activateRef}
          onActivationAvailabilityChange={setActivationAvailable}
          paused={paused}
          reducedMotion={reducedMotion}
        />
        <span className={styles.sceneRule} aria-hidden="true" />
        <span className={styles.paneLabel} aria-hidden="true">{copy.pane}</span>
      </div>
      <div className={styles.controls}>
        <button type="button" className={styles.wipe} disabled={!activationAvailable} onClick={() => activateRef.current?.()}>
          {copy.action}
        </button>
        {!reducedMotion ? (
          <button type="button" className={styles.wipe} aria-pressed={paused} onClick={() => setPaused((value) => !value)}>
            {paused ? "Resume motion" : "Pause motion"}
          </button>
        ) : null}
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
          <p className={styles.hint}>{copy.hint}</p>
        )}
      </div>
    </section>
  );
}
