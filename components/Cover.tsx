import type { CSSProperties } from "react";
import { formatNumber, typeCoverLine, type Title } from "@/lib/catalogue";
import { BookClothSchema, bindingOf, type Cloth } from "@/lib/cloth";
import "@/lib/font-faces.css";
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
export type CoverTitle = Pick<Title, "slug" | "title" | "hook" | "question" | "genre"> & { thread?: Title["thread"]; cover?: Title["cover"]; cloth?: Cloth | null };

type Props = {
  title: CoverTitle;
  /** Overrides the title's own picture; null shows the type-only cover. */
  picture?: CoverPictureProps | null;
  number?: number | null;
  /** The name this copy was printed for, set under the title. */
  printedFor?: string;
  stage?: CoverStage;
  live?: boolean; // this cover holds the page's one live signal
  heading?: "h1" | "h2" | "h3" | "p";
  priority?: boolean;
  sizes?: string;
  className?: string;
};

/**
 * A title's colours for whatever wears them: its own binding in its world's cloth, or, with no cloth (a sample, a blank cover, a page
 * about a genre), the genre's band. `deep` is for a world's own cloth, at the size of a screen.
 */
export function bandStyle(t: Pick<CoverTitle, "genre" | "thread"> & { slug?: string; cloth?: Cloth | null }, deep = false): CSSProperties {
  const binding = t.slug ? bindingOf(t.slug, t.cloth, deep) : null;
  if (binding) {
    const face = BookClothSchema.safeParse(t.cloth).data?.face;
    return {
      "--band": binding.band,
      "--band-ink": binding.ink,
      "--type-ground": binding.figure,
      "--type-line": binding.figureInk,
      "--cloth": binding.image,
      "--cloth-repeat": binding.repeat,
      // Set on every book, so a cover printed on another world's cloth never takes that world's border.
      "--border": binding.border ?? "initial",
      "--mark-day": binding.dark,
      "--mark-night": binding.light,
      ...(face ? { "--face": `"${face.family}", var(--font-frame), serif`, "--face-weight": face.weight, "--face-tracking": `${face.tracking}em` } : {}),
    } as CSSProperties;
  }
  return {
    "--cloth": "none",
    "--type-ground": "var(--ink)",
    "--band": `var(--${t.genre})`,
    "--band-ink": `var(--${t.genre}-ink)`,
    // A type-only cover's line sits on ink: yellow reads there, so mystery keeps its band colour and the others use their light ink.
    "--type-line": t.genre === "mystery" ? "var(--band)" : "var(--band-ink)",
    ...(t.thread ? { "--thread": `var(--${t.thread})` } : {}),
  } as CSSProperties;
}

/** Whether the ink on the title's band is light, for a drawing that has to be printed in it. */
export const lightInk = (t: Pick<CoverTitle, "slug" | "genre" | "cloth">, deep = false) => (bindingOf(t.slug, t.cloth, deep)?.ink ?? (t.genre === "mystery" ? "" : "#ffffff")) === "#ffffff";

/** The size of a type-only cover's line, in hundredths of the cover's width: a longer line is set smaller, to stay inside its panel. */
const lineSize = (line: string) => Math.min(12.5, 84 / Math.sqrt(line.length)).toFixed(2);

export function Cover({
  title: t,
  picture: given,
  number,
  printedFor,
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

  const line = typeCoverLine[t.slug] ?? t.question;
  const binding = t.slug ? bindingOf(t.slug, t.cloth) : null;
  const board = binding?.board ?? "bands";
  const typeCover = <div className={styles.typeCover}>{line ? <p style={{ "--line": lineSize(line) } as CSSProperties}>{line}</p> : null}</div>;

  return (
    <figure
      data-book={stage === "ready" || undefined}
      className={[styles.cover, className].filter(Boolean).join(" ")}
      style={bandStyle(t)}
      data-stage={stage}
      data-board={board}
      data-stamped={binding?.border ? "" : undefined}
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
      {t.thread ? <div className={styles.thread} data-part="thread" /> : t.cloth && (picture || board === "side") ? <div className={styles.cloth} data-part="cloth" /> : null}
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
        {printedFor ? <p className={styles.printed}>Printed for {printedFor}</p> : null}
      </figcaption>
    </figure>
  );
}
