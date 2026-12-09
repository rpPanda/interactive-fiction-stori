"use client";

import Image from "next/image";
import { useState, type ReactNode } from "react";
import styles from "./Cover.module.css";

type Props = { src: string; alt: string; unoptimized?: boolean; sizes: string; priority: boolean; fallback: ReactNode };

/** The cover's picture, or the type-only cover in its place if the picture does not load (including a failure before hydration). */
export function CoverPicture({ src, alt, unoptimized, sizes, priority, fallback }: Props) {
  const [broken, setBroken] = useState(false);
  if (broken) return fallback;
  return (
    <Image
      ref={(img) => {
        if (img?.complete && img.naturalWidth === 0) setBroken(true);
      }}
      className={styles.image}
      src={src}
      alt={alt}
      fill
      unoptimized={unoptimized}
      sizes={sizes}
      priority={priority}
      onError={() => setBroken(true)}
    />
  );
}
