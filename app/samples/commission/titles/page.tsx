import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Masthead } from "@/components/Masthead";
import { Shelf } from "@/components/Shelf";
import { sampleShelfTitle } from "@/lib/samples";
import {
  commissionedTitles,
  GENRES,
  LENGTHS,
  TONES,
  WORLDS,
  type Genre,
  type Length,
  type Tone,
  type WorldId,
} from "@/lib/catalogue";
import styles from "../commission.module.css";

export const metadata: Metadata = { title: "Commissioned for you" };

const titles = commissionedTitles().map(sampleShelfTitle);

type Params = Record<string, string | string[] | undefined>;

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

function termsLine(params: Params) {
  const genres = Object.keys(GENRES) as Genre[];
  const genre = pick(params.genre, genres, "mystery");
  const threadValue = pick(params.thread, [...genres, "none"] as const, "none");
  const thread = threadValue === "none" || threadValue === genre ? null : threadValue;
  const world = pick(params.world, Object.keys(WORLDS) as WorldId[], "holmes");
  const tone = pick(params.tone, TONES as Tone[], "wry");
  const length = pick(params.length, Object.keys(LENGTHS) as Length[], "medium");
  const kind = thread ? `${GENRES[genre].label} with a ${thread} thread` : GENRES[genre].label;
  return `${kind}, in the world of ${WORLDS[world].name}, told ${tone}, at ${LENGTHS[length].label.toLowerCase()} length.`;
}

export default function CommissionedTitles({ searchParams }: PageProps<"/samples/commission/titles">) {
  return (
    <>
      <Masthead
        aside={
          <Link href="/samples" className="textlink">
            All samples
          </Link>
        }
      >
        <span>Commission a title</span>
      </Masthead>
      <main id="main">
        <div className={styles.summary}>
          <h1 className={styles.summaryHeading}>Commissioned for you</h1>
          <Suspense fallback={<p className={styles.terms}>&nbsp;</p>}>
            {searchParams.then((p) => (
              <p className={styles.terms}>{termsLine(p)}</p>
            ))}
          </Suspense>
          <p className={styles.sampleNote}>
            Synthetic samples. Until real worlds are built, every commission returns these three.
          </p>
        </div>
        <Shelf titles={titles} label="Commissioned for you" emerge />
        <div className={styles.again}>
          <Link href="/samples/commission" className="textlink">
            Change the terms
          </Link>
        </div>
      </main>
    </>
  );
}
