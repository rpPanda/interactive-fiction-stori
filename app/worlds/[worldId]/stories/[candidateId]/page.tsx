import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { requireWorld } from "@/src/auth/access";
import { authorExperience, authorStoryPreview } from "@/src/story/author-story";
import { TONE_LABEL } from "@/src/story/terms";
import { plateForAuthorCandidate } from "@/src/plates";
import { UUID, viewerDb } from "@/src/viewer/queries";
import { looksFor } from "@/src/viewer/look";
import { GENRES, knownGenre } from "@/lib/catalogue";
import { kitOf } from "@/lib/kit";
import { buildCustomExperience, composeCustomKit, readingRecipes } from "@/lib/reading-recipes";
import { houseKits } from "@/lib/published-looks";
import type { RecipeId, ReadingExperienceV1 } from "@/lib/reading-experience";
import { Cover } from "@/components/Cover";
import { Masthead } from "../../../room";
import a from "../../../author.module.css";
import { DrawStoryCover } from "../stories-forms";
import s from "../stories.module.css";
import { CandidateReadingExperience } from "./CandidateReadingExperience";

export const metadata: Metadata = { title: "Story preview" };

type Props = { params: Promise<{ worldId: string; candidateId: string }> };

export default function StoryPreviewPage(props: Props) {
  return (
    <Suspense
      fallback={
        <>
          <Masthead />
          <main id="main" className={a.page} />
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
  const db = viewerDb();
  const [story, experience, cover, lookOptions] = await Promise.all([
    authorStoryPreview(db, worldId, candidateId),
    authorExperience(db, worldId, candidateId),
    plateForAuthorCandidate(db, worldId, candidateId),
    looksFor(db, worldId),
  ]);
  if (!story || !experience) notFound();

  const worldDrafts = lookOptions.choices.flatMap((choice) => {
    if (choice.source === "published") return [];
    const kit = kitOf(choice.look);
    return kit ? [{ name: kit.name, kit, rationale: choice.rationale }] : [];
  });
  const allRecipes = readingRecipes();
  const customExperiences: Partial<Record<RecipeId, ReadingExperienceV1>> = {};
  const recipes = allRecipes.filter((recipe) => {
    try {
      customExperiences[recipe.id] = buildCustomExperience(recipe.id, experience.worldKit);
      return true;
    } catch {
      // A pinned world look can still be readable even when it no longer passes the stricter save checks.
      return false;
    }
  });
  const bases = houseKits().flatMap(({ kit }) => {
    const composed = composeCustomKit(kit, experience.worldKit);
    return composed ? [{ name: kit.name, kit: composed }] : [];
  });

  return (
    <>
      <Masthead world={world} current="stories" />
      <main id="main" className={a.page}>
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

        <section className={a.section} aria-labelledby="cover-image">
          <h2 className={a.heading} id="cover-image">
            Cover image
          </h2>
          <Cover
            title={{ slug: story.id, title: story.title, hook: story.hook, question: story.title, genre: knownGenre(story.genre) }}
            picture={cover}
            heading="h3"
          />
          {cover ? (
            <p className={s.empty}>This is the exact cover image readers will see if you include it when publishing. It will not be redrawn.</p>
          ) : story.published ? (
            <p className={s.empty}>This story was published type-only, without a cover image.</p>
          ) : (
            <p className={s.empty}>No image is attached; the title will remain type-only unless you draw one.</p>
          )}
          {!story.published && !cover ? <DrawStoryCover worldId={worldId} storyId={story.id} /> : null}
        </section>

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

        <CandidateReadingExperience
          worldId={worldId}
          storyId={story.id}
          storyTitle={story.title}
          genre={experience.genre}
          plannedChapters={experience.plannedChapters}
          selectedIllustrationChapters={experience.selectedIllustrationChapters}
          worldKit={experience.worldKit}
          recipes={recipes}
          customExperiences={customExperiences}
          bases={bases}
          worldDrafts={worldDrafts}
          saved={experience.saved}
          readOnlyReason={experience.readOnlyReason}
          openingText={story.opening}
          hasCover={Boolean(cover)}
          published={story.published}
        />
      </main>
    </>
  );
}
