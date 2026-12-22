import type { Metadata } from "next";
import styles from "../sign-in/card.module.css";
import { Stage } from "../sign-in/stage";

export const metadata: Metadata = { title: "Privacy" };

export default function PrivacyPage() {
  return (
    <Stage
      running="Privacy"
      heading="What we keep, and for how long."
      kind="Notice"
      lede={
        <p className={styles.lede}>
          This page covers what ifstori keeps about your reading, how long it is kept, and how to delete your account. Email hello@ifstori.website with any question about it.
        </p>
      }
    >
      <section className={styles.section} aria-labelledby="record-heading">
        <h2 id="record-heading">What we record while you read</h2>
        <p>
          When you are signed in and read a story, ifstori keeps a few moments of it: when the story starts; when a chapter’s first prose is shown, and how long you waited for it when that is measured; when you accept a choice; when the story finishes; and your answer to “Would you read another?” if you give one.
        </p>
        <p>
          Each moment is one row, linked to its story and so to your account. A row holds the chapter number and a time. It holds no prose, no choice text, no names, no email addresses and no links.
        </p>
        <p>We use these moments to see how long stories take to begin and how far readers get. Reports print totals only, never who read what.</p>
      </section>

      <section className={styles.section} aria-labelledby="keep-heading">
        <h2 id="keep-heading">How long we keep it</h2>
        <p>
          A weekly cleanup deletes milestone rows older than 90 days. It also removes the request, output and parsed text of model calls older than 90 days, and keeps the cost of each call. The cleanup can run up to seven days late, so something older than 90 days may still be there for up to a week.
        </p>
      </section>

      <section className={styles.section} aria-labelledby="write-heading">
        <h2 id="write-heading">Writing your chapters</h2>
        <p>
          Chapters are written by AI models. To write one, the story so far, including your choices, is sent to the model providers we use. The request and the reply are kept as text until the cleanup described above removes them. We have not set how long a provider keeps what it receives, and this notice makes no promise about it.
        </p>
      </section>

      <section className={styles.section} aria-labelledby="delete-heading">
        <h2 id="delete-heading">Deleting your account</h2>
        <p>
          The operator deletes accounts by hand, so it is not instant. Email hello@ifstori.website from the address on your account to ask for deletion. Copies held in database backups are not removed at the same moment.
        </p>
      </section>
    </Stage>
  );
}
