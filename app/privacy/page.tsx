import type { Metadata } from "next";
import { Masthead } from "@/components/Masthead";
import styles from "../sign-in/card.module.css";

export const metadata: Metadata = { title: "Privacy" };

export default function PrivacyPage() {
  return (
    <>
      <Masthead account={false}>
        <strong>Privacy</strong>
      </Masthead>
      <main id="main" className={styles.column}>
        <section className={styles.intro} aria-labelledby="privacy-heading">
          <h1 id="privacy-heading" className={styles.heading}>
            What we keep, and for how long.
          </h1>
          <p className={styles.lede}>
            This page covers what ifstori keeps about your reading, how long it is kept, and how to delete your account. Email hello@ifstori.website with any question about it.
          </p>
        </section>

        <section className={styles.section} aria-labelledby="record-heading">
          <h2 id="record-heading">What we record while you read</h2>
          <p>
            When you are signed in and read a story, ifstori keeps a few moments of it: when the story starts; when a chapter’s first prose is shown, and how long you waited for it when that is measured; when you accept a choice; when the story finishes; and your answer to “Would you read another?” if you give one.
          </p>
          <p>
            Each moment is one row, linked to its story and so to your account. A row holds the chapter number and a time. It holds no prose, no choice text, no names, no email addresses and no web addresses.
          </p>
          <p>We use these moments to see how long stories take to begin and how far readers get. Reports print totals only, never who read what.</p>
        </section>

        <section className={styles.section} aria-labelledby="keep-heading">
          <h2 id="keep-heading">How long we keep it</h2>
          <p>
            A weekly cleanup deletes milestone rows older than 90 days. It also removes the request, output and parsed text of model calls older than 90 days, and keeps the cost of each call. The cleanup can run up to seven days late, so something older than 90 days may still be there for up to a week.
          </p>
        </section>

        <section className={styles.section} aria-labelledby="else-heading">
          <h2 id="else-heading">What else we keep</h2>
          <p>
            <strong>Your editions and reading place.</strong> When you are signed in, your editions, where you were in each one, and your reading settings (night reading, text size and whole-chapter reading) are kept against your account, so they follow you to other browsers you sign in on.
          </p>
          <p>
            <strong>Titles saved for later.</strong> These are stored only in this browser, not sent to your account, and are cleared when you sign out or another account signs in. Deleting your account remotely cannot remove a copy from browser storage; clear this site&apos;s browser data to remove it.
          </p>
          <p>
            <strong>Your own model key.</strong> If you add a model provider key in Settings, it is stored encrypted. The page shows only a short prefix and the last four characters of the key. Your model choices and monthly limit are stored with it.
          </p>
          <p>
            <strong>Sign-in sessions.</strong> Each session records the IP address and the browser user agent it started from.
          </p>
          <p>
            <strong>A reader cookie.</strong> While the site lets people read without signing in, a browser that reads that way is given a random reader id in a cookie called eoo_reader, kept for up to a year.
          </p>
          <p>
            <strong>Server logs.</strong> Server logs can include story, job and user IDs. No retention period is promised for them.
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
            The operator deletes accounts by hand, so it is not instant. Email hello@ifstori.website from the address on your account to ask for deletion.
          </p>
          <p>
            Deletion removes your sign-in, your account-synced editions, places and settings, your own model key, and your stories, including your published editions. Their reading records go with them, and the text of your model calls is cleared at once. Titles saved for later are browser-only and are not removed from a device by account deletion.
          </p>
          <p>
            Some records are kept without your name or account link: the cost of each model call, and rights-confirmation and moderation records, each under a random marker.
          </p>
          <p>
            Copies held in database backups are not removed at the same moment.
          </p>
        </section>
      </main>
    </>
  );
}
