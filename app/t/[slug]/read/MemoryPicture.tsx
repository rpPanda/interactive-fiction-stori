"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import styles from "./memory-picture.module.css";

export type MemoryPictureData = {
  src: string;
  alt: string;
  placeName?: string;
  width: number;
  height: number;
};

export type MemoryPictureReservation = Pick<MemoryPictureData, "placeName" | "width" | "height">;

type MemoryPictureProps = {
  picture: MemoryPictureData | null;
  /** Pass on the first render to reserve space for art that may arrive later. */
  reserve?: MemoryPictureReservation;
  variant?: "plate" | "thumbnail";
  off?: boolean;
  /** Called once with the source when it fails to load or decode, so the parent can stop offering it. */
  onFail?: (src: string) => void;
};

type PictureResult = {
  src: string;
  status: "ready" | "failed";
};

type PictureSlot = MemoryPictureReservation & { reserved: boolean };

export function memoryPictureState(
  source: string | null,
  result: PictureResult | null,
): "loading" | "ready" | "failed" {
  if (!source) return "loading";
  if (result?.src !== source) return "loading";
  return result.status;
}

const hasDimensions = (picture: Pick<MemoryPictureData, "width" | "height">) =>
  Number.isFinite(picture.width) && picture.width > 0 && Number.isFinite(picture.height) && picture.height > 0;

async function decodePicture(
  image: HTMLImageElement,
  src: string,
  setResult: (result: PictureResult) => void,
) {
  try {
    if (typeof image.decode === "function") await image.decode();
    if (image.isConnected) {
      setResult({ src, status: image.naturalWidth > 0 ? "ready" : "failed" });
    }
  } catch {
    if (image.isConnected) setResult({ src, status: "failed" });
  }
}

export function MemoryPicture({ picture, reserve, variant = "plate", off = false, onFail }: MemoryPictureProps) {
  const [slot] = useState<PictureSlot | null>(() => {
    if (reserve && hasDimensions(reserve)) return { ...reserve, reserved: true };
    return picture?.src && hasDimensions(picture) ? { ...picture, reserved: false } : null;
  });
  const [result, setResult] = useState<PictureResult | null>(null);
  const imageRef = useRef<HTMLImageElement>(null);

  const source = picture?.src && hasDimensions(picture) ? picture : null;
  const sourceUrl = source?.src ?? null;
  const state = memoryPictureState(sourceUrl, result);
  const ready = state === "ready";

  useEffect(() => {
    const image = imageRef.current;
    if (sourceUrl && image?.complete) void decodePicture(image, sourceUrl, setResult);
  }, [off, sourceUrl]);

  useEffect(() => {
    if (sourceUrl && state === "failed") onFail?.(sourceUrl);
  }, [sourceUrl, state, onFail]);

  if (off || !slot || state === "failed") return null;

  return (
    <figure className={styles.figure} data-variant={variant} data-ready={ready || undefined}>
      {source ? (
        <Image
          key={source.src}
          src={source.src}
          alt={source.alt}
          width={source.width}
          height={source.height}
          sizes={variant === "thumbnail" ? "6rem" : "(max-width: 700px) 100vw, 40rem"}
          loading={variant === "thumbnail" ? "lazy" : "eager"}
          decoding="async"
          unoptimized
          className={styles.image}
          style={slot.reserved ? { aspectRatio: `${slot.width} / ${slot.height}` } : undefined}
          ref={imageRef}
          aria-hidden={!ready}
          onLoad={(event) => {
            void decodePicture(event.currentTarget, source.src, setResult);
          }}
          onError={() => setResult({ src: source.src, status: "failed" })}
        />
      ) : (
        <span
          className={styles.reserved}
          style={{ aspectRatio: `${slot.width} / ${slot.height}` }}
          aria-hidden="true"
        />
      )}
      {variant === "plate" && slot.placeName ? <figcaption aria-hidden={!ready}>{slot.placeName}</figcaption> : null}
    </figure>
  );
}
