import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { unitWord } from "@/src/viewer/map";
import { getWorld, topLabels, UUID, viewerDb } from "@/src/viewer/queries";
import { getFlagged } from "@/src/viewer/review";
import { editingEnabled } from "@/src/world/edits";
import { AskBar } from "../../ask";
import { LastEdit } from "../../last-edit";
import { Flagged } from "../../flagged";
import { Masthead } from "../../room";
import s from "../../viewer.module.css";

export const metadata: Metadata = { title: "Review" };

type Props = { params: Promise<{ worldId: string }>; searchParams: Promise<{ edited?: string; show?: string }> };

const KINDS = [
  ["all", "Everything"],
  ["moment", "Moments"],
  ["fact", "Facts"],
  ["event", "Events"],
  ["what someone knows", "What people know"],
] as const;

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
  const [flagged, labels] = await Promise.all([getFlagged(db, worldId), topLabels(db, worldId)]);
  const unit = unitWord(labels);
  const editing = editingEnabled();
  const query = await searchParams;
  const show = KINDS.find(([key]) => key === query.show)?.[0] ?? "all";
  const shown = show === "all" ? flagged : flagged.filter((f) => f.what === show);

  return (
    <>
      <Masthead world={world} current="review" />
      {editing ? <AskBar worldId={worldId} /> : null}
      <main className={`${s.page} ${s.measure}`}>
        {editing ? <LastEdit worldId={worldId} seq={query.edited} /> : null}
        <div>
          <h1 className={s.title}>Review</h1>
          <p className={s.lede}>
            What the builder found in the book but a check doubted, waiting for a decision. Items about the most-named people come first, because
            they matter most to a story.
          </p>
        </div>
        <nav className={s.tabs} aria-label="What to review">
          {KINDS.map(([key, label]) => (
            <Link key={key} href={`/worlds/${worldId}/review${key === "all" ? "" : `?show=${key}`}`} aria-current={key === show ? "page" : undefined}>
              {label}
              <span>{key === "all" ? flagged.length : flagged.filter((f) => f.what === key).length}</span>
            </Link>
          ))}
        </nav>
        {shown.length ? (
          <ol className={s.ledger}>
            {shown.slice(0, SHOWN).map((f) => (
              <Flagged key={f.id} worldId={worldId} item={f} unit={unit} editing={editing} back={`/worlds/${worldId}/review`} />
            ))}
          </ol>
        ) : (
          <p className={s.meta}>Nothing waiting.</p>
        )}
        {shown.length > SHOWN ? <p className={s.meta}>Showing the first {SHOWN} of {shown.length}. The rest move up as these are decided.</p> : null}
      </main>
    </>
  );
}
