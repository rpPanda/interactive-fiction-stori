import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { requireWorld } from "@/src/auth/access";
import { authorStoryPreview } from "@/src/story/author-story";
import { TONE_LABEL } from "@/src/story/terms";
import { UUID, viewerDb } from "@/src/viewer/queries";
import { GENRES, knownGenre } from "@/lib/catalogue";
import { Masthead } from "../../../room";
import a from "../../../author.module.css";
import { PublishStory } from "../stories-forms";
import s from "../stories.module.css";

export const metadata: Metadata = { title: "Story preview" };

type Props = { params: Promise<{ worldId: string; candidateId: string }> };

export default function StoryPreviewPage(props: Props) {
  return (
    <Suspense
      fallback={
        <>
          <Masthead />
          <main className={a.page} />
        </>
      }
    >
      <Preview {...props} />
    </Suspense>
  );
}

/** The author reads a ready story before it is on the shelf. Only the world's author (or the superadmin) gets past requireWorld, and only a candidate of this world is found. */
async function Preview({ params }: Props) {
  await connection();
  const { worldId, candidateId } = await params;
  if (!UUID.test(worldId) || !UUID.test(candidateId)) notFound();
  const world = await requireWorld(worldId, "edit");
  const story = await authorStoryPreview(viewerDb(), worldId, candidateId);
  if (!story) notFound();

  return (
    <>
      <Masthead world={world} current="stories" />
      <main className={a.page}>
        <div className={s.head}>
          <p>
            <Link href={`/worlds/${worldId}/stories`} className={a.link}>
              Back to your stories
            </Link>
          </p>
          <h1 className={a.title}>{story.title}</h1>
          {story.hook ? <p className={a.lede}>{story.hook}</p> : null}
          <p className={s.meta}>
            From your premise: {story.premise}. {GENRES[knownGenre(story.genre)].label} · {story.tone ? TONE_LABEL[story.tone] : "The world's tone"}
          </p>
        </div>

        <section className={a.section} aria-labelledby="cover">
          <h2 className={a.heading} id="cover">
            Back cover
          </h2>
          <div className={s.reading}>
            {story.blurb ? <p>{story.blurb}</p> : null}
            {story.stakes ? <p>{story.stakes}</p> : null}
          </div>
        </section>

        <section className={a.section} aria-labelledby="opening">
          <h2 className={a.heading} id="opening">
            Opening chapter
          </h2>
          {story.opening.length ? (
            <div className={s.reading}>
              {story.opening.map((paragraph, i) => (
                <p key={i}>{paragraph}</p>
              ))}
            </div>
          ) : (
            <p className={s.empty}>The opening is not written yet.</p>
          )}
        </section>

        <section className={a.section} aria-labelledby="shelf">
          <h2 className={a.heading} id="shelf">
            Put it on the shelf
          </h2>
          {story.published ? (
            <p className={s.empty}>This story is on the shelf. Readers can begin it, as they begin any title.</p>
          ) : (
            <div className={s.side}>
              <PublishStory worldId={worldId} storyId={story.id} />
            </div>
          )}
        </section>
      </main>
    </>
  );
}
