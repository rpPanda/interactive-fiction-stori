import type { CSSProperties, ReactNode } from "react";
import { Mark } from "@/components/Mark";
import { Masthead } from "@/components/Masthead";
import styles from "./card.module.css";

const BANDS = {
  mystery: { "--band": "var(--mystery)", "--band-ink": "var(--mystery-ink)" },
  adventure: { "--band": "var(--adventure)", "--band-ink": "var(--adventure-ink)" },
} as const;

/** The page of an account matter: a plain statement on the board, and the reader's card beside it. */
export function Stage({
  running,
  heading,
  band = "mystery",
  kind = "Reader’s card",
  menu = false,
  lede,
  children,
}: {
  running: string;
  heading: string;
  band?: keyof typeof BANDS;
  kind?: string;
  menu?: boolean;
  lede: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <Masthead account={menu}>
        <strong>{running}</strong>
      </Masthead>
      <main className={styles.stage}>
        <section className={styles.intro} aria-labelledby="stage-heading">
          <h1 id="stage-heading" className={styles.heading}>
            {heading}
          </h1>
          {lede}
          <Mark className={styles.plate} />
        </section>
        <section className={styles.card} style={BANDS[band] as CSSProperties} aria-label={kind}>
          <div className={styles.band}>
            <Mark className={styles.mark} />
            <span className={styles.brand}>ifstori</span>
            <span className={styles.kind}>{kind}</span>
          </div>
          <div className={styles.body}>{children}</div>
        </section>
      </main>
    </>
  );
}
