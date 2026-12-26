import Link from "next/link";
import styles from "./Colophon.module.css";

export function Colophon() {
  return (
    <footer className={styles.colophon}>
      <p className={styles.note}>
        Each story is printed once, for one reader. Open one from tonight’s shelf, or ask any world for one of
        your own.
      </p>
      <nav aria-label="More">
        <Link href="/books">Your books</Link>
        <Link href="/settings" style={{ marginLeft: "1.5rem" }}>
          Settings
        </Link>
      </nav>
    </footer>
  );
}
