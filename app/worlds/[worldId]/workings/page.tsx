import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { requireSuperadmin, requireWorld } from "@/src/auth/access";
import { UUID } from "@/src/viewer/queries";
import { Masthead } from "../../room";
import s from "../../viewer.module.css";

export const metadata: Metadata = { title: "Workings" };

type Props = { params: Promise<{ worldId: string }> };

const PAGES = [
  ["/map", "Map", "The presence chart for every kind: people, places, groups, things, and pairs."],
  ["/timeline", "Timeline", "Events as the book tells them or in story order, and the world after any part."],
  ["/material", "Material", "Ways in, unsettled matters and what is always true, with their edits."],
  ["/profile", "Profile", "What the world is and how its book sounds, line by line with its passages."],
  ["/review", "Review", "What the builder found in the book but a check doubted, waiting for accept or reject. Authors answer these under Questions."],
  ["/proposals", "Proposals", "Changes the model proposed from an instruction, waiting to be accepted."],
  ["/quality", "Quality", "Sampled precision, answer-key recall, evidence and coverage."],
  ["/report", "Report", "Tokens, windows and model calls of the build."],
] as const;

export default function WorkingsPage({ params }: Props) {
  return (
    <Suspense
      fallback={
        <>
          <Masthead />
          <main id="main" className={`${s.page} ${s.measure}`} />
        </>
      }
    >
      <Workings params={params} />
    </Suspense>
  );
}

async function Workings({ params }: Props) {
  await connection();
  const { worldId } = await params;
  if (!UUID.test(worldId)) notFound();
  await requireSuperadmin();
  const world = await requireWorld(worldId, "view");
  return (
    <>
      <Masthead world={world} current="workings" />
      <main id="main" className={`${s.page} ${s.measure}`}>
        <div>
          <h1 className={s.title}>Workings</h1>
          <p className={s.lede}>The builder’s own pages, for the people who run ifstori. An author doesn’t need them to bring a book to a story.</p>
        </div>
        <ol className={s.ledger}>
          {PAGES.map(([path, label, what]) => (
            <li key={path} className={s.ledgerRow}>
              <div>
                <h2 className={s.worldName}>
                  <Link href={`/worlds/${worldId}${path}`}>{label}</Link>
                </h2>
                <p className={s.meta}>{what}</p>
              </div>
            </li>
          ))}
        </ol>
      </main>
    </>
  );
}
