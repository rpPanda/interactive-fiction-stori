"use client";

import Image from "next/image";
import { useState, type SyntheticEvent } from "react";
import styles from "./memory-picture.module.css";

export type MemoryPictureData = {
  src: string;
  alt: string;
  placeName: string;
  width: number;
  height: number;
};

export type MemoryPictureReservation = Pick<MemoryPictureData, "placeName" | "width" | "height">;

type MemoryPictureProps = {
  picture: MemoryPictureData | null;
  reserve?: MemoryPictureReservation;
  variant?: "plate" | "thumbnail";
  off?: boolean;
};

const hasDimensions = (picture: Pick<MemoryPictureData, "width" | "height">) =>
  Number.isFinite(picture.width) && picture.width > 0 && Number.isFinite(picture.height) && picture.height > 0;

export function MemoryPicture({ picture, reserve, variant = "plate", off = false }: MemoryPictureProps) {
  const [slot] = useState<MemoryPictureReservation | null>(() => {
    if (reserve && hasDimensions(reserve)) return reserve;
    return picture?.src && hasDimensions(picture) ? picture : null;
  });
  const [decodedSrc, setDecodedSrc] = useState<string | null>(null);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  const source = picture?.src && hasDimensions(picture) ? picture : null;
  const failed = Boolean(source && failedSrc === source.src);
  const ready = Boolean(source && decodedSrc === source.src && !failed);

  if (off || !slot) return null;

  async function decode(event: SyntheticEvent<HTMLImageElement>) {
    const image = event.currentTarget;
    const src = source?.src;
    if (!src) return;

    try {
      if (typeof image.decode === "function") await image.decode();
      if (!image.isConnected) return;
      if (image.naturalWidth > 0) setDecodedSrc(src);
      else setFailedSrc(src);
    } catch {
      if (image.isConnected) setFailedSrc(src);
    }
  }

  return (
    <figure className={styles.figure} data-variant={variant} data-ready={ready || undefined} data-failed={failed || undefined}>
      {source ? (
        <Image
          key={source.src}
          src={source.src}
          alt={source.alt}
          width={slot.width}
          height={slot.height}
          sizes={variant === "thumbnail" ? "6rem" : "(max-width: 700px) 100vw, 40rem"}
          loading="lazy"
          decoding="async"
          unoptimized
          className={styles.image}
          aria-hidden={!ready}
          onLoad={decode}
          onError={() => setFailedSrc(source.src)}
        />
      ) : (
        <span
          className={styles.reserved}
          style={{ aspectRatio: `${slot.width} / ${slot.height}` }}
          aria-hidden="true"
        />
      )}
      {variant === "plate" ? <figcaption aria-hidden={!ready}>{slot.placeName}</figcaption> : null}
    </figure>
  );
}
