import type { Metadata } from "next";
import Link from "next/link";
import { Masthead } from "@/components/Masthead";
import { Books } from "./Books";
import styles from "./books.module.css";

export const metadata: Metadata = { title: "Your books" };

export default function YourBooks() {
  return (
    <>
      <Masthead
        aside={
          <Link href="/" className="textlink">
            Tonight’s titles
          </Link>
        }
      >
        <strong>Your books</strong>
      </Masthead>
      <main className={styles.page}>
        <Books />
      </main>
    </>
  );
}
