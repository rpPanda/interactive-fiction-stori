import Image from "next/image";
import type { CSSProperties } from "react";
import { formatNumber, typeCoverLine, type Title } from "@/lib/catalogue";
import { Mark } from "./Mark";
import styles from "./Cover.module.css";

/**
 * blank: the bands are printed, nothing else yet.
 * titled: title and hook are on the band; the picture has not arrived.
 * developing: the picture is coming up in place.
 * ready: finished.
 */
export type CoverStage = "blank" | "titled" | "developing" | "ready";

/** What a cover prints: a catalogue title is more than this, and so is a book kept from one. */
export type CoverTitle = Pick<Title, "slug" | "title" | "hook" | "genre" | "thread" | "cover" | "question">;

type Props = {
  title: CoverTitle;
  number?: number | null;
  stage?: CoverStage;
  live?: boolean; // this cover holds the page's one live signal
  heading?: "h1" | "h2" | "h3" | "p";
  priority?: boolean;
  sizes?: string;
  className?: string;
};

export function bandStyle(t: Pick<CoverTitle, "genre" | "thread">): CSSProperties {
  return {
    "--band": `var(--${t.genre})`,
    "--band-ink": `var(--${t.genre}-ink)`,
    ...(t.thread ? { "--thread": `var(--${t.thread})` } : {}),
  } as CSSProperties;
}

export function Cover({
  title: t,
  number,
  stage = "ready",
  live = false,
  heading: Heading = "h2",
  priority = false,
  sizes = "(max-width: 700px) 84vw, 30vw",
  className,
}: Props) {
  const failed = t.cover.src === null;
  const showPicture = stage === "developing" || stage === "ready";

  return (
    <figure
      className={[styles.cover, className].filter(Boolean).join(" ")}
      style={bandStyle(t)}
      data-stage={stage}
      data-live={live || undefined}
    >
      <div className={styles.top} data-part="top">
        <Mark className={styles.mark} />
        <span className={styles.series}>Edition of One</span>
        <span className={styles.number}>
          {number ? (
            formatNumber(number)
          ) : (
            <>
              No.<span className={styles.blank} />
              <span className="visually-hidden">not yet numbered</span>
            </>
          )}
        </span>
      </div>
      {t.thread ? <div className={styles.thread} data-part="thread" /> : null}
      <div className={styles.picture} data-part="picture">
        {showPicture && !failed && t.cover.src ? (
          <Image
            className={styles.image}
            src={t.cover.src}
            alt={t.cover.alt}
            fill
            sizes={sizes}
            priority={priority}
          />
        ) : null}
        {showPicture && failed ? (
          <p className={styles.typeCover} role="img" aria-label={t.cover.alt}>
            {typeCoverLine[t.slug] ?? t.question}
          </p>
        ) : null}
        {!showPicture ? (
          <span className={styles.pending} role="img" aria-label="Cover picture still developing" />
        ) : null}
      </div>
      <figcaption className={styles.bottom} data-part="bottom">
        <Heading className={styles.title}>{t.title}</Heading>
        {t.hook ? <p className={styles.hook}>{t.hook}</p> : null}
      </figcaption>
    </figure>
  );
}
