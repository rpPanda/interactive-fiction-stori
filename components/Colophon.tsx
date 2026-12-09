import Link from "next/link";
import styles from "./Colophon.module.css";

export function Colophon() {
  return (
    <footer className={styles.colophon}>
      <p className={styles.note}>
        Edition of One prints each story once, for one reader. Three titles are ready each night, the same three for
        everyone; any world will make you another.
      </p>
      <nav aria-label="More">
        <Link href="/books">Your books</Link>
        <Link href="/settings" style={{ marginLeft: "1.5rem" }}>
          Your own key
        </Link>
      </nav>
    </footer>
  );
}
