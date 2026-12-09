import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { unitWord } from "@/src/viewer/map";
import { getWorld, topLabels, UUID, viewerDb } from "@/src/viewer/queries";
import { getFlaggedInteractions, pairKey } from "@/src/viewer/relationships";
import { editingEnabled } from "@/src/world/edits";
import { AskBar } from "../../ask";
import { LastEdit } from "../../last-edit";
import { FlaggedInteraction } from "../../flagged";
import { Masthead } from "../../room";
import s from "../../viewer.module.css";

export const metadata: Metadata = { title: "Review" };

type Props = { params: Promise<{ worldId: string }>; searchParams: Promise<{ edited?: string }> };

export default function ReviewPage(props: Props) {
  return (
    <Suspense
      fallback={
        <>
          <Masthead />
          <main className={`${s.page} ${s.measure}`} />
        </>
      }
    >
      <Review {...props} />
    </Suspense>
  );
}

const SHOWN = 60;

async function Review({ params, searchParams }: Props) {
  await connection();
  const { worldId } = await params;
  if (!UUID.test(worldId)) notFound();
  const db = viewerDb();
  const world = await getWorld(db, worldId);
  if (!world) notFound();
  const [flagged, labels] = await Promise.all([getFlaggedInteractions(db, worldId), topLabels(db, worldId)]);
  const unit = unitWord(labels);
  const editing = editingEnabled();

  return (
    <>
      <Masthead world={world} current="review" />
      {editing ? <AskBar worldId={worldId} /> : null}
      <main className={`${s.page} ${s.measure}`}>
        {editing ? <LastEdit worldId={worldId} seq={(await searchParams).edited} /> : null}
        <div>
          <h1 className={s.title}>Review</h1>
          <p className={s.lede}>
            What the builder found in the book but a check doubted, waiting for a decision. The most-named characters come first, because their
            relationships matter most to a story.
          </p>
        </div>
        <section className={s.section} aria-labelledby="relationships">
          <div className={s.panelHead}>
            <h2 id="relationships" className={s.heading}>
              Relationships
            </h2>
            <span className={s.meta}>{flagged.length} waiting</span>
          </div>
          {flagged.length ? (
            <ol className={s.ledger}>
              {flagged.slice(0, SHOWN).map((f) => (
                <FlaggedInteraction key={f.id} worldId={worldId} item={f} unit={unit} editing={editing} back={`/worlds/${worldId}/review`} />
              ))}
            </ol>
          ) : (
            <p className={s.meta}>Nothing waiting.</p>
          )}
          {flagged.length > SHOWN ? (
            <p className={s.meta}>
              Showing the first {SHOWN}. The rest appear as these are decided, or on each pair&rsquo;s page, such as{" "}
              <Link href={`/worlds/${worldId}/pairs/${pairKey(flagged[SHOWN].from.id, flagged[SHOWN].toward.id).replace(".", "/")}`} className={s.link}>
                {flagged[SHOWN].from.name} and {flagged[SHOWN].toward.name}
              </Link>
              .
            </p>
          ) : null}
        </section>
      </main>
    </>
  );
}
