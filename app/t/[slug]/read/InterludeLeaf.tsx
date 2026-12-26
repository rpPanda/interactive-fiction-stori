"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes } from "react";
import type { Interlude, InteriorMode, ReadingEffect } from "@/lib/reading-experience";
import type { WaitReason, WaitState } from "@/lib/waiting-scene-state";
import type { InterludeMaterial, InterludePlate } from "./interlude-material";
import { partEndWords } from "./kit-marks";
import { MemoryPicture, type MemoryPictureData } from "./MemoryPicture";
import { WAITING_EFFECT_COPY, WaitingEffect, type WaitingEffectKind } from "./WaitingEffect";
import styles from "./interlude.module.css";

export type InterludeWait = Extract<WaitState, { phase: "waiting" | "ready" }>;
export type WaitStage = Extract<WaitState, { phase: "waiting" }>["stage"];
/** The reader's own picture of a chapter they have finished. Uncaptioned, as DESIGN.md sets the between-acts picture. */
export type InterludePicture = MemoryPictureData & { chapter: number };

export type LeafBlock =
  | { kind: "quiet" }
  | { kind: "memory"; plate: InterludePlate | null; excerpt: string | null }
  | { kind: "letters"; letter: NonNullable<InterludeMaterial["letter"]> }
  | { kind: "casebook"; people: string[] }
  | { kind: "journey"; stops: InterludeMaterial["stops"] }
  | { kind: "collection"; records: InterludeMaterial["records"] };

const QUIET: LeafBlock = { kind: "quiet" };

/** One mode's content with the §4 fallbacks applied. Interior off removes every picture; text substitutes stay. */
export function leafBlock(
  mode: Interlude,
  material: InterludeMaterial,
  interior: InteriorMode,
  overrides: { plate?: InterludePlate | null; records?: InterludeMaterial["records"] } = {},
): LeafBlock {
  const picture = (plate: InterludePlate | null) => (interior === "off" ? null : plate);
  const selectedPlate = overrides.plate === undefined ? material.plate : overrides.plate;
  const records = overrides.records ?? material.records;
  const memory = (): LeafBlock =>
    material.passage ? { kind: "memory", plate: picture(selectedPlate), excerpt: material.passage.text } : QUIET;
  const collection = (): LeafBlock =>
    records.length
      ? { kind: "collection", records: records.map((record) => ({ ...record, miniature: picture(record.miniature) })) }
      : QUIET;
  switch (mode) {
    case "quiet":
      return QUIET;
    case "memory":
      return memory();
    case "letters":
      return material.letter ? { kind: "letters", letter: material.letter } : memory();
    case "casebook":
      return material.people.length ? { kind: "casebook", people: material.people.slice(0, 3) } : collection();
    case "journey": {
      const [first, ...rest] = material.stops;
      if (!first) return QUIET;
      if (rest.length) return { kind: "journey", stops: material.stops.map((stop) => ({ ...stop, plate: picture(stop.plate) })) };
      const plate = picture(first.plate);
      return plate || first.toldLine ? { kind: "memory", plate, excerpt: first.toldLine } : QUIET;
    }
    case "collection":
      return collection();
  }
}

const STATUS = {
  first: "Your first chapter is being set.",
  chapter: "The next chapter is being set.",
  passage: "This chapter is still being set.",
  offer: "Your choices are being set.",
  longer: "This is taking longer than usual.",
  saved: "Your place is saved. You can return from Your books.",
};

const READY = {
  passage: { status: "New words are here.", action: "Continue reading" },
  choices: { status: "Your choices are ready.", action: "See choices" },
  ending: { status: "The ending is ready.", action: "Read the ending" },
} as const;

const ACTIVITY = {
  memory: "Read the passage",
  letters: "Unfold the letter",
  casebook: "Who you have met",
  journey: "Follow the journey",
  collection: "Look back over the chapters",
} as const;

// 0 nothing, 1 picture, 2 activity, 3 recollection. A ready wait opens no further than the stage it reached.
const STAGE_RANK = { immediate: 0, scene: 1, activity: 2, recall: 3, long: 3 } as const;

function reasonWords(reason: WaitReason, partStage: "planning" | "writing" | undefined): string {
  switch (reason) {
    case "first":
      return STATUS.first;
    case "chapter":
      return STATUS.chapter;
    case "part":
      return partEndWords(partStage);
    case "passage":
      return STATUS.passage;
    case "offer":
      return STATUS.offer;
  }
}

/** The one visible status sentence. A kept or saved place is claimed only at the long stage, and only when persisted. */
export function statusFor(wait: InterludeWait, partStage: "planning" | "writing" | undefined, placeSaved: boolean): string {
  if (wait.phase === "ready") return READY[wait.destination].status;
  if (wait.stage === "long") return placeSaved ? STATUS.saved : STATUS.longer;
  return reasonWords(wait.reason, partStage);
}

const aspectOf = (plate: InterludePlate) => (plate.width > 0 && plate.height > 0 ? plate.width / plate.height : 3 / 2);

function Still({ plate, className, onFail }: { plate: InterludePlate; className?: string; onFail: (src: string) => void }) {
  return (
    <Image
      src={plate.src}
      alt={plate.alt}
      width={plate.width}
      height={plate.height}
      sizes="(max-width: 700px) 40vw, 12rem"
      unoptimized
      className={className}
      onError={() => onFail(plate.src)}
    />
  );
}

type PanelProps = {
  id: string;
  block: LeafBlock;
  usable: (plate: InterludePlate | null) => InterludePlate | null;
  pictures: InterludePicture[];
  onFail: (src: string) => void;
  onOpenPerson: (name: string, from: HTMLElement) => void;
};

function Panel({ id, block, usable, pictures, onFail, onOpenPerson }: PanelProps) {
  switch (block.kind) {
    case "memory":
      return block.excerpt ? (
        <blockquote id={id} className={styles.excerpt}>
          <p>{block.excerpt}</p>
        </blockquote>
      ) : null;
    case "letters":
      return (
        <div id={id} className={styles.letter} role="group" aria-label="A letter">
          {block.letter.lines
            .filter((line) => line.kind !== "break")
            .map((line, index) => (
              <p key={index} className={styles.letterLine} data-kind={line.kind}>
                {line.text}
              </p>
            ))}
        </div>
      );
    case "casebook":
      return (
        <ul id={id} className={styles.people} aria-label="People you have met">
          {block.people.map((name) => (
            <li key={name}>
              <button type="button" className={styles.person} onClick={(event) => onOpenPerson(name, event.currentTarget)}>
                {name}
              </button>
            </li>
          ))}
        </ul>
      );
    case "journey":
      return (
        <ol id={id} className={styles.stops}>
          {block.stops.map((stop) => {
            const plate = usable(stop.plate);
            return (
              <li key={`${stop.chapter}-${stop.placeName}`}>
                <p className={styles.stopName}>{stop.placeName}</p>
                {stop.toldLine ? <p className={styles.stopLine}>{stop.toldLine}</p> : null}
                {plate ? <Still plate={plate} className={styles.thumb} onFail={onFail} /> : null}
              </li>
            );
          })}
        </ol>
      );
    case "collection":
      return (
        <ol id={id} className={styles.stops}>
          {block.records.map((record) => {
            const picture = pictures.find((shown) => shown.chapter === record.chapter);
            const miniature = usable(record.miniature);
            return (
              <li key={record.chapter}>
                <p className={styles.stopName}>{record.heading}</p>
                <p className={styles.stopLine}>{record.toldLine}</p>
                {picture ? <MemoryPicture picture={picture} variant="thumbnail" onFail={onFail} /> : null}
                {!picture && miniature ? <Still plate={miniature} className={styles.thumb} onFail={onFail} /> : null}
              </li>
            );
          })}
        </ol>
      );
    case "quiet":
      return null;
  }
}

/** A control on a bar. If it has focus as it leaves the page, focus first moves to a control that stays. */
function BarButton({ keepFocus, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { keepFocus: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const button = ref.current;
    return () => {
      if (button && document.activeElement === button) keepFocus();
    };
  }, [keepFocus]);
  return <button {...props} ref={ref} type="button" className={styles.action} />;
}

export type InterludeLeafProps = {
  wait: InterludeWait;
  mode: Interlude;
  effect: ReadingEffect;
  interior: InteriorMode;
  material: InterludeMaterial;
  /** The reader's own chapter pictures, undefined until the page has read them. The passage's chapter shows at the scene stage only if it was there when that stage first rendered with them; none in quiet mode or with interior off. */
  pictures?: InterludePicture[];
  /** A part-end leaf hides collection history and may use its own plate without cloning all material. */
  partEnd?: boolean;
  partPlate?: InterludePlate | null;
  /** Part-end wording only; the parent knows whether the part is being planned or written. */
  partStage?: "planning" | "writing";
  /** Read only when wait is ready: the stage the wait had reached when its content arrived. Nothing opens beyond it. */
  stageReached?: WaitStage;
  /** True only when the reader's place is persisted; the ≥75 s promise is shown only then. */
  placeSaved?: boolean;
  reducedMotion?: boolean;
  onEngage?: () => void;
  onSkip?: () => void;
  onPause?: (paused: boolean) => void;
  onOpenPerson: (name: string, from: HTMLElement) => void;
  onRecap: (from: HTMLElement) => void;
  /** Given in the preview, where "Your books" must not navigate or prefetch: it becomes a button that calls this. */
  onBooks?: () => void;
  onReturn: () => void;
};

/**
 * Between two chapters: one status sentence, an optional picture, one optional activity, the recap and books links.
 * Pure from props; the parent owns timing, announcements, focus after return, and keying (one key per wait identity).
 */
export function InterludeLeaf({
  wait,
  mode,
  effect,
  interior,
  material,
  pictures,
  partEnd = false,
  partPlate,
  partStage,
  stageReached = "immediate",
  placeSaved = false,
  reducedMotion = false,
  onEngage,
  onSkip,
  onPause,
  onOpenPerson,
  onRecap,
  onBooks,
  onReturn,
}: InterludeLeafProps) {
  const [skipped, setSkipped] = useState(false);
  const [paused, setPaused] = useState(false);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState<string[]>([]);
  const [sceneChoice, setSceneChoice] = useState<InterludePicture | null | undefined>(undefined);
  const [activationAvailable, setActivationAvailable] = useState(true);
  const imageRef = useRef<HTMLImageElement>(null);
  const activateRef = useRef<(() => void) | null>(null);
  const recapRef = useRef<HTMLButtonElement>(null);
  const keepFocus = useCallback(() => recapRef.current?.focus({ preventScroll: true }), []);
  const panelId = useId();

  const block = leafBlock(mode, material, interior, {
    ...(partEnd ? { records: [] } : {}),
    ...(partPlate !== undefined ? { plate: partPlate } : {}),
  });
  const rank = STAGE_RANK[wait.phase === "ready" ? stageReached : wait.stage];
  const fail = (src: string) => setFailed((list) => (list.includes(src) ? list : [...list, src]));
  const usable = (plate: InterludePlate | null) => (plate && !failed.includes(plate.src) ? plate : null);

  const noScene = mode === "quiet" || interior === "off";
  if (sceneChoice === undefined && rank >= 1 && (noScene || pictures !== undefined)) {
    setSceneChoice(noScene ? null : (pictures?.find((picture) => picture.chapter === material.passage?.chapter) ?? null));
  }
  const scene = sceneChoice && !skipped && !failed.includes(sceneChoice.src) ? sceneChoice : null;
  const shownPictures = interior === "off" ? [] : (pictures ?? []).filter((picture) => !failed.includes(picture.src));
  const art = !skipped && rank >= 1 && block.kind === "memory" && !scene ? usable(block.plate) : null;
  const animated: WaitingEffectKind | null = art && effect !== "still" && !reducedMotion ? effect : null;
  const activityLabel = !skipped && rank >= 2 && block.kind !== "quiet" && !(block.kind === "memory" && !block.excerpt)
    ? ACTIVITY[block.kind]
    : null;
  const showSkip = !skipped && (art !== null || scene !== null || activityLabel !== null);
  const recent = rank >= 3 && !partEnd ? (material.records.at(-1)?.toldLine ?? null) : null;

  function activate() {
    onEngage?.();
    activateRef.current?.();
  }

  function togglePause() {
    const next = !paused;
    setPaused(next);
    onPause?.(next);
  }

  function toggleActivity() {
    const next = !open;
    setOpen(next);
    if (next) onEngage?.();
  }

  // Focus moves to a control that stays, before the picture and bar leave the page.
  function skip() {
    keepFocus();
    setSkipped(true);
    onSkip?.();
  }

  return (
    <section className={styles.leaf} aria-label="Between the chapters" data-kind={block.kind}>
      <p className={styles.status}>{statusFor(wait, partStage, placeSaved)}</p>
      {block.kind === "quiet" ? <span className={styles.ornament} aria-hidden="true" /> : null}
      {wait.phase === "ready" ? (
        <button type="button" id="wait-return" className={styles.ready} onClick={onReturn}>
          {READY[wait.destination].action}
        </button>
      ) : null}
      {scene ? (
        <div style={{ width: "min(100%, 24rem)" }}>
          <MemoryPicture picture={scene} onFail={fail} />
        </div>
      ) : null}
      {art ? (
        <figure className={styles.art} style={{ width: `min(100%, ${16 * aspectOf(art)}rem)`, aspectRatio: aspectOf(art) }}>
          <Image
            ref={imageRef}
            src={art.src}
            alt={art.alt}
            width={art.width}
            height={art.height}
            sizes="(max-width: 700px) 100vw, 24rem"
            unoptimized
            onError={() => fail(art.src)}
          />
          {animated ? (
            <WaitingEffect
              kind={animated}
              imageRef={imageRef}
              imageSrc={art.src}
              activateRef={activateRef}
              onActivationAvailabilityChange={setActivationAvailable}
              paused={paused}
              reducedMotion={reducedMotion}
            />
          ) : null}
        </figure>
      ) : null}
      {animated ? (
        <div className={styles.bar}>
          <BarButton keepFocus={keepFocus} disabled={!activationAvailable} onClick={activate}>
            {WAITING_EFFECT_COPY[animated].action}
          </BarButton>
          <BarButton keepFocus={keepFocus} onClick={togglePause}>
            {paused ? "Resume motion" : "Pause motion"}
          </BarButton>
        </div>
      ) : null}
      {activityLabel || showSkip ? (
        <div className={styles.bar}>
          {activityLabel ? (
            <BarButton
              keepFocus={keepFocus}
              aria-expanded={open}
              aria-controls={open ? panelId : undefined}
              onClick={toggleActivity}
            >
              {activityLabel}
            </BarButton>
          ) : null}
          {showSkip ? (
            <BarButton keepFocus={keepFocus} onClick={skip}>
              Skip this
            </BarButton>
          ) : null}
        </div>
      ) : null}
      {activityLabel && open ? (
        <Panel id={panelId} block={block} usable={usable} pictures={shownPictures.filter((picture) => picture.chapter !== scene?.chapter)} onFail={fail} onOpenPerson={onOpenPerson} />
      ) : null}
      {recent ? <p className={styles.recent}>{recent}</p> : null}
      <div className={styles.links}>
        <button ref={recapRef} type="button" className={styles.textControl} onClick={(event) => onRecap(event.currentTarget)}>
          Read the story so far
        </button>
        {onBooks ? (
          <button type="button" className={styles.textControl} onClick={onBooks}>
            Your books
          </button>
        ) : (
          <Link href="/books" className={styles.textControl}>
            Your books
          </Link>
        )}
      </div>
    </section>
  );
}
