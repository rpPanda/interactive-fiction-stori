import type { CSSProperties } from "react";
import { formatNumber, typeCoverLine, type Title } from "@/lib/catalogue";
import { CoverPicture } from "./CoverPicture";
import { Mark } from "./Mark";
import styles from "./Cover.module.css";

/**
 * blank: the bands are printed, nothing else yet.
 * titled: title and hook are on the band; the picture has not arrived.
 * developing: the picture is coming up in place.
 * ready: finished.
 */
export type CoverStage = "blank" | "titled" | "developing" | "ready";

/** A picture for the cover, as src/plates `plateFor` returns it. */
export type CoverPictureProps = { src: string; alt: string; unoptimized?: boolean };

/** What a cover prints: a sample title, a live one (src/story/titles), or a book kept from one; a live picture comes in `picture`. */
export type CoverTitle = Pick<Title, "slug" | "title" | "hook" | "question" | "genre"> & { thread?: Title["thread"]; cover?: Title["cover"] };

type Props = {
  title: CoverTitle;
  /** Overrides the title's own picture; null shows the type-only cover. */
  picture?: CoverPictureProps | null;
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
    // A type-only cover's line sits on ink: yellow reads there, so mystery keeps its band colour and the others use their light ink.
    "--type-line": t.genre === "mystery" ? "var(--band)" : "var(--band-ink)",
    ...(t.thread ? { "--thread": `var(--${t.thread})` } : {}),
  } as CSSProperties;
}

export function Cover({
  title: t,
  picture: given,
  number,
  stage = "ready",
  live = false,
  heading: Heading = "h2",
  priority = false,
  sizes = "(max-width: 700px) 84vw, 30vw",
  className,
}: Props) {
  const own = t.cover?.src ? { src: t.cover.src, alt: t.cover.alt, unoptimized: t.cover.unoptimized } : null;
  const picture = given === undefined ? own : given;
  const showPicture = stage === "developing" || stage === "ready";

  const typeCover = (
    <p className={styles.typeCover}>
      {typeCoverLine[t.slug] ?? t.question}
    </p>
  );

  return (
    <figure
      className={[styles.cover, className].filter(Boolean).join(" ")}
      style={bandStyle(t)}
      data-stage={stage}
      data-live={live || undefined}
    >
      <div className={styles.top} data-part="top">
        <Mark className={styles.mark} />
        <span className={styles.series}>ifstori</span>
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
        {showPicture && picture ? (
          <CoverPicture src={picture.src} alt={picture.alt} unoptimized={picture.unoptimized} sizes={sizes} priority={priority} fallback={typeCover} />
        ) : null}
        {showPicture && !picture ? typeCover : null}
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
