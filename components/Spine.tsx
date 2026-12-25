import { bindingOf } from "@/lib/cloth";
import { bandStyle, type CoverTitle } from "./Cover";
import styles from "./Spine.module.css";

/** A book's spine as it is printed: its cloth, title and number. It fills whatever holds it (a button on the shelf, a side of the bound book). */
export function Spine({ title: t, number }: { title: Pick<CoverTitle, "slug" | "title" | "genre" | "cloth">; number?: number | null }) {
  return (
    <span className={styles.spine} style={bandStyle(t)} data-spine={bindingOf(t.slug, t.cloth)?.spine}>
      <span className={styles.title}>
        <span>{t.title}</span>
      </span>
      {number ? <span className={styles.number}>{String(number).padStart(4, "0")}</span> : null}
    </span>
  );
}
