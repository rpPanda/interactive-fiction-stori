import type { Metadata } from "next";
import Link from "next/link";
import { Masthead } from "@/components/Masthead";
import styles from "./notice.module.css";

export const metadata: Metadata = { title: "Not found" };

export default function NotFound() {
  return (
    <>
      <Masthead />
      <main id="main" className={styles.page}>
        <h1 className={styles.headline}>This page is not in the book.</h1>
        <p className={styles.lede}>The address may be mistyped, or the page may have moved.</p>
        <p className={styles.actions}>
          <Link href="/" className="textlink">
            Browse tonight’s titles
          </Link>
        </p>
      </main>
    </>
  );
}
