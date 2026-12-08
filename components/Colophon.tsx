import Link from "next/link";
import styles from "./Colophon.module.css";

const states = [
  { href: "/?state=first", label: "First visit" },
  { href: "/?state=returning", label: "Reader in progress" },
  { href: "/?state=other-device", label: "Continuing from another device" },
  { href: "/?state=generating", label: "Titles still printing" },
];

export function Colophon() {
  return (
    <footer className={styles.colophon}>
      <p className={styles.note}>
        Every title, cover and passage here is a synthetic sample, written to show the design. No
        world has been built and no reader has opened these books. Three new titles each night, the
        same three for everyone.
      </p>
      <nav aria-labelledby="demo-states" className={styles.demo}>
        <p id="demo-states" className={styles.demoLabel}>
          Demonstration states
        </p>
        <ul className={styles.states}>
          {states.map((s) => (
            <li key={s.href}>
              <Link href={s.href}>{s.label}</Link>
            </li>
          ))}
        </ul>
      </nav>
    </footer>
  );
}
