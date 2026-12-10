import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { requireWorld } from "@/src/auth/access";
import { authorStoriesOf, stalledCandidates, type AuthorStoryRow } from "@/src/story/author-story";
import { allowedGenres } from "@/src/story/genres";
import { DEFAULT_TONE, TONE_LABEL, TONES } from "@/src/story/terms";
import { controlsFor } from "@/src/world/controls-read";
import { viewerDb, UUID } from "@/src/viewer/queries";
import { later } from "@/src/work";
import { GENRES, knownGenre } from "@/lib/catalogue";
import { planningTime } from "@/lib/titles";
import { Masthead } from "../../room";
import { RefreshWhileWorking } from "../../refresh-while";
import a from "../../author.module.css";
import { PublishStory, StoryAsk } from "./stories-forms";
import s from "./stories.module.css";

export const metadata: Metadata = { title: "Stories" };

type Props = { params: Promise<{ worldId: string }> };

export default function StoriesPage(props: Props) {
  return (
    <Suspense
      fallback={
        <>
          <Masthead />
          <main className={a.page} />
        </>
      }
    >
      <Stories {...props} />
    </Suspense>
  );
}

function stateWord(row: AuthorStoryRow): string {
  if (row.published) return "On the shelf";
  if (row.state === "ready") return "Written, not yet on the shelf";
  if (row.state === "writing") return "Being written";
  if (row.state === "planning") return row.working ? "Being planned" : "Waiting to be planned";
  return "Not made";
}

/** The next step for a story that was not made, in the author's terms: the reasons the work gave are read here, never shown. */
function nextStep(problems: string[]): string {
  const says = (words: string) => problems.some((p) => p.includes(words));
  if (says("site's keys")) return "Your account cannot use the site's keys for this. Add a key of your own in Settings, then ask again.";
  if (says("monthly limit")) return "The monthly limit you set for your key is reached. Raise it in Settings, or ask again next month.";
  if (says("allow each reader")) return "You have used today's share of the site's keys. Ask again tomorrow.";
  if (says("budget")) return "The day's budget for new stories is spent. Ask again tomorrow.";
  if (says("no longer ready")) return "This world is no longer ready for a story. Mark it ready again, then ask.";
  if (says("published again")) return "The world changed after this was asked for. Ask again to plan it on the world as it is now.";
  return "This story could not be made. Ask again with the premise changed.";
}

async function Stories({ params }: Props) {
  await connection();
  const { worldId } = await params;
  if (!UUID.test(worldId)) notFound();
  const db = viewerDb();
  // Private to the author: only the world's own author (or the superadmin) may see or ask here.
  const world = await requireWorld(worldId, "edit");
  const [genres, controls, rows] = await Promise.all([allowedGenres(db, worldId), controlsFor(db, worldId), authorStoriesOf(db, worldId)]);
  // A candidate whose run was lost (no run holds it, and nothing has moved for two minutes) is sent again, as a build is.
  for (const id of await stalledCandidates(db, worldId)) later({ kind: "author", authorStoryId: id });
  const busy = rows.some((r) => r.state === "planning" || r.state === "writing");
  const worldTone = controls.tone ?? DEFAULT_TONE;
  const genreOptions = genres.map((g) => ({ value: g, label: GENRES[knownGenre(g)].label }));
  const toneOptions = [{ value: "", label: `The world's tone (${TONE_LABEL[worldTone]})` }, ...TONES.map((t) => ({ value: t, label: TONE_LABEL[t] }))];

  return (
    <>
      <Masthead world={world} current="stories" />
      <main className={a.page}>
        <div className={s.head}>
          <h1 className={a.title}>Stories</h1>
          <p className={a.lede}>
            A story planned from your premise, set in {world.name}. It stays yours alone until you put it on the shelf, and readers see nothing of it before then.
          </p>
        </div>

        <section className={a.section} aria-labelledby="ask">
          <h2 className={a.heading} id="ask">
            Ask for a story
          </h2>
          <StoryAsk worldId={worldId} genres={genreOptions} tones={toneOptions} time={planningTime("short")} />
        </section>

        <section className={a.section} aria-labelledby="made">
          <h2 className={a.heading} id="made">
            Your stories in {world.name}
          </h2>
          {rows.length ? (
            <ol className={s.rows}>
              {rows.map((r) => (
                <li key={r.id} className={s.row}>
                  <p className={s.state}>{stateWord(r)}</p>
                  <div className={s.body}>
                    <h3>{r.title ?? r.premise}</h3>
                    {r.title ? <p className={s.premise}>{r.premise}</p> : null}
                    <p className={s.meta}>
                      {GENRES[knownGenre(r.genre)].label} · {r.tone ? TONE_LABEL[r.tone] : "The world's tone"}
                    </p>
                    {r.state === "ready" ? (
                      <p>
                        <Link href={`/worlds/${worldId}/stories/${r.id}`} className={a.link}>
                          Read the opening
                        </Link>
                      </p>
                    ) : null}
                    {r.state === "failed" ? <p className={s.next}>{nextStep(r.problems)}</p> : null}
                  </div>
                  {r.state === "ready" && !r.published ? (
                    <div className={s.side}>
                      <PublishStory worldId={worldId} storyId={r.id} />
                    </div>
                  ) : null}
                </li>
              ))}
            </ol>
          ) : (
            <p className={s.empty}>No stories asked for in {world.name} yet. Ask for one above: it is planned from your premise, and it stays private until you publish it.</p>
          )}
        </section>
        {busy ? <RefreshWhileWorking /> : null}
      </main>
    </>
  );
}
