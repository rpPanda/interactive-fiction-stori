import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { authorizeWorld, requireWorld } from "@/src/auth/access";
import { currentReader } from "@/src/identity/reader";
import { flaggedIn } from "@/src/story/checks/flags";
import { shelvable } from "@/src/story/desk";
import { deskTitles, type DeskRow } from "@/src/story/titles";
import { GENRES } from "@/lib/catalogue";
import { LENGTH_LABEL } from "@/src/story/terms";
import { BONDS, CONTENT_NOTICES, ENDINGS, ERAS, KIND_TAGS, MOODS, PACES, PLOTS, PROTAGONISTS, SETTINGS, STAKES, STRUCTURES, THEMES, TROPES } from "@/src/story/tags";
import { UUID, viewerDb } from "@/src/viewer/queries";
import { currentState, editingEnabled } from "@/src/world/edits";
import { BackCover, Decide, Flagged, Shelve, TitleTags } from "../../desk-forms";
import { Masthead } from "../../room";
import a from "../../author.module.css";
import s from "../../viewer.module.css";

export const metadata: Metadata = { title: "Title desk" };

type Props = { params: Promise<{ worldId: string }> };

export default function TitlesPage(props: Props) {
  return (
    <Suspense
      fallback={
        <>
          <Masthead />
          <main id="main" className={a.page} />
        </>
      }
    >
      <Titles {...props} />
    </Suspense>
  );
}

export const STATE_WORD: Record<DeskRow["state"], string> = { listed: "On the shelf", unlisted: "Taken off the shelf", approval: "Waiting for your approval", writing: "Being prepared", failed: "Failed" };

const TAG_GROUPS = [
  { key: "kind", label: "Story kind", options: KIND_TAGS },
  { key: "moods", label: "Moods", options: MOODS },
  { key: "pace", label: "Pace", options: PACES },
  { key: "era", label: "Era", options: ERAS },
  { key: "setting", label: "Setting", options: SETTINGS },
  { key: "themes", label: "Themes", options: THEMES },
  { key: "bonds", label: "Relationships", options: BONDS },
  { key: "tropes", label: "Tropes", options: TROPES },
  { key: "plot", label: "Plot", options: PLOTS },
  { key: "stakes", label: "Stakes", options: STAKES },
  { key: "protagonist", label: "Lead character", options: PROTAGONISTS },
  { key: "structure", label: "Structure", options: STRUCTURES },
  { key: "ending", label: "Ending", options: ENDINGS },
  { key: "notices", label: "Content notices", options: CONTENT_NOTICES },
] as const;

async function Titles({ params }: Props) {
  await connection();
  const { worldId } = await params;
  if (!UUID.test(worldId)) notFound();
  const db = viewerDb();
  const world = await requireWorld(worldId, "view");
  const canEdit = (await authorizeWorld(worldId, "edit")).ok;
  const editing = editingEnabled();
  const reader = await currentReader();
  const [rows, held, mine, flags] = await Promise.all([deskTitles(db, worldId), currentState(db, worldId), reader?.kind === "user" ? shelvable(db, worldId, reader.id) : Promise.resolve([]), flaggedIn(db, worldId, reader?.isSuperadmin ?? false)]);
  const shown = rows.filter((r) => r.title);
  const stopped = rows.filter((r) => !r.title);
  const approval = held.controls?.approval === true;

  return (
    <>
      <Masthead world={world} current="ready" note="Title desk" />
      <main id="main" className={a.page}>
        <div className={a.intro}>
          <h1 className={a.title}>Title desk</h1>
          <p className={a.lede}>
            Every title on the shelf of {world.name} as a reader sees it. Approve a title, take it off the shelf, or change what its back cover says.{" "}
            {approval ? "New titles wait here for your approval before readers see them." : "New titles reach readers as soon as they are written."}{" "}
            <Link href={`/worlds/${worldId}/ready#defaults`} className={a.link}>
              Change that
            </Link>
          </p>
          {!editing ? <p className={a.meta}>Editing is switched off on this server, so nothing here can be changed.</p> : null}
        </div>

        <section className={a.section} aria-labelledby="shelf-h">
          <h2 id="shelf-h" className={s.heading}>
            On your shelf
          </h2>
          {shown.length ? (
            shown.map((r) => {
              const t = r.title!;
              return (
                <article key={r.planId} className={a.deskRow}>
                  <div className={a.deskBody}>
                    <h3>{t.title}</h3>
                    <span className={a.meta}>
                      {GENRES[t.genre]?.label ?? t.genre} · {LENGTH_LABEL[t.length]} · {t.tellingLine}
                    </span>
                    <p>{t.hook}</p>
                    <p>{t.blurb}</p>
                    <p className={a.hint}>
                      <b>At stake:</b> {t.stakes}
                    </p>
                    <p className={a.hint}>
                      <b>It begins:</b> {t.firstSentence}
                    </p>
                    <p className={a.hint}>
                      <b>In it:</b> {t.cast.map((c) => c.name).join(", ")}
                    </p>
                    {editing && r.written ? <BackCover worldId={worldId} planId={r.planId} blurb={t.blurb} stakes={t.stakes} own={Boolean(r.entry?.copy)} /> : null}
                    {canEdit && r.written ? <TitleTags worldId={worldId} planId={r.planId} tags={t.tags} own={Boolean(r.entry?.tags)} groups={TAG_GROUPS} /> : null}
                  </div>
                  <div className={a.deskSide}>
                    <span className={a.deskState}>{STATE_WORD[r.state]}</span>
                    {r.why ? <span className={a.deskWhy}>{r.why}</span> : null}
                    {r.entry?.copy ? <span className={a.deskWhy}>Its back cover is in your words.</span> : null}
                    {editing ? (
                      <>
                        {r.state !== "listed" && r.entry?.status !== "approved" ? <Decide worldId={worldId} planId={r.planId} status="approved" label="Approve it" pendingLabel="Approving…" /> : null}
                        {r.state === "listed" || r.state === "approval" ? <Decide worldId={worldId} planId={r.planId} status="unlisted" label="Take it off the shelf" pendingLabel="Taking it off…" /> : null}
                        {r.state === "unlisted" ? <Decide worldId={worldId} planId={r.planId} status="" label="Put it back" pendingLabel="Putting it back…" /> : null}
                        {r.state === "listed" && r.entry?.status === "approved" ? <Decide worldId={worldId} planId={r.planId} status="" label="Remove my approval" pendingLabel="Removing…" /> : null}
                      </>
                    ) : null}
                  </div>
                </article>
              );
            })
          ) : (
            <p className={a.lede}>No title has been written for this shelf yet.</p>
          )}
        </section>

        {flags.length ? (
          <section className={a.section} aria-labelledby="flags-h">
            <h2 id="flags-h" className={s.heading}>
              Chapters to look at
            </h2>
            <p className={a.lede}>
              {reader?.isSuperadmin
                ? "Each chapter is read once before a reader sees it. These had already been read when the check ran, so they stand as written. You see every one in this world, including those on stories their readers keep private."
                : "Each chapter is read once before a reader sees it. These are on stories their readers have shared, and had already been read when the check ran, so they stand as written. You see what was found, never the story or who is reading it."}
            </p>
            {flags.map((f) => (
              <article key={f.id} className={a.deskRow}>
                <div className={a.deskBody}>
                  <p>{f.note}</p>
                </div>
                <div className={a.deskSide}>
                  <span className={a.deskState}>{f.takenDown ? "Taken down" : "Open"}</span>
                  {f.shared ? null : <span className={a.deskWhy}>On a private story: yours alone.</span>}
                  {editing ? <Flagged worldId={worldId} reportId={f.id} takenDown={f.takenDown} /> : null}
                </div>
              </article>
            ))}
          </section>
        ) : null}

        {stopped.length ? (
          <section className={a.section} aria-labelledby="stopped-h">
            <h2 id="stopped-h" className={s.heading}>
              Not shown to readers
            </h2>
            <p className={a.lede}>These are not on the shelf, and each says why.</p>
            {stopped.map((r) => (
              <article key={r.planId} className={a.deskRow}>
                <div className={a.deskBody}>
                  <h3>{r.name}</h3>
                  <p className={a.hint}>{r.why ? `${r.why.charAt(0).toUpperCase()}${r.why.slice(1)}.` : null}</p>
                </div>
                <div className={a.deskSide}>
                  <span className={a.deskState}>{STATE_WORD[r.state]}</span>
                </div>
              </article>
            ))}
          </section>
        ) : null}

        {editing ? (
          <section className={a.section} aria-labelledby="shelve-h">
            <h2 id="shelve-h" className={s.heading}>
              Shelve one of your stories
            </h2>
            {mine.length ? (
              <>
                <p className={a.lede}>A story you began here and read at least to the end of its first chapter can become a title: its first chapter and the choices after it are kept, and a back cover is written for it.</p>
                <Shelve worldId={worldId} stories={mine} />
              </>
            ) : (
              <p className={a.lede}>Begin a story in this world and read its first chapter, and it can be put on the shelf from here.</p>
            )}
          </section>
        ) : null}
      </main>
    </>
  );
}
