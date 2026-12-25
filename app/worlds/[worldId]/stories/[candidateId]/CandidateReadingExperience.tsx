"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Genre } from "@/lib/catalogue";
import type { ReadingExperienceIssue, ReadingExperienceV1, RecipeId } from "@/lib/reading-experience";
import { saveAuthorExperienceAction, type ExperienceResult } from "@/app/worlds/author-story-actions";
import type { AuthorExperienceView } from "@/src/story/author-story";
import { ReadingExperienceForm, type ReadingExperienceDraftStatus, type ReadingExperienceRecipe, type ReadingBase, type WorldKitDraft } from "./ReadingExperienceForm";
import { ReadingPreview } from "./ReadingPreview";
import { PublishStory } from "../stories-forms";
import a from "../../../author.module.css";
import s from "../stories.module.css";
import styles from "./candidate-reading-experience.module.css";

type SavedExperience = AuthorExperienceView["saved"];

export type CandidateReadingExperienceProps = {
  worldId: string;
  storyId: string;
  storyTitle: string;
  genre: Genre;
  plannedChapters: number;
  worldKit: AuthorExperienceView["worldKit"];
  recipes: ReadingExperienceRecipe[];
  customExperiences: Partial<Record<RecipeId, ReadingExperienceV1>>;
  bases: ReadingBase[];
  worldDrafts: WorldKitDraft[];
  saved: SavedExperience;
  readOnly: boolean;
  openingText: string[];
  hasCover: boolean;
  published: boolean;
};

const NO_ISSUES: ReadingExperienceIssue[] = [];
const STALE_EXPERIENCE = "This story changed. Reload the saved version before publishing.";

/** A never-saved inherited design may fail today's save floor; publication still follows the existing fallback. */
export function readingExperiencePublishBlockReason(status: ReadingExperienceDraftStatus, saved: SavedExperience): string | null {
  if (saved.damaged) return "Save a replacement reading experience before publishing.";
  if (status.dirty) return "Save this story’s reading experience before publishing.";
  if (!status.valid && (saved.experience !== null || saved.revision !== 0)) {
    return "Fix the marked reading experience settings before publishing.";
  }
  return null;
}

export function CandidateReadingExperience({
  worldId,
  storyId,
  storyTitle,
  genre,
  plannedChapters,
  worldKit,
  recipes,
  customExperiences,
  bases,
  worldDrafts,
  saved: initialSaved,
  readOnly,
  openingText,
  hasCover,
  published,
}: CandidateReadingExperienceProps) {
  const router = useRouter();
  const [stored, setStored] = useState(initialSaved);
  const [experience, setExperience] = useState<ReadingExperienceV1 | null>(initialSaved.experience);
  const [draftStatus, setDraftStatus] = useState<ReadingExperienceDraftStatus>({ dirty: false, valid: true, errors: NO_ISSUES });
  const [saveResult, setSaveResult] = useState<ExperienceResult>(null);
  const [pending, startTransition] = useTransition();

  const serverErrors = saveResult?.ok === false ? (saveResult.errors ?? NO_ISSUES) : NO_ISSUES;
  const saveError = saveResult?.ok === false ? saveResult.error : null;
  const saveWasStale = saveError === STALE_EXPERIENCE;
  const blockReason = readingExperiencePublishBlockReason(draftStatus, stored);
  const canPublish = !pending && blockReason === null;
  const inheritedFallback =
    !draftStatus.valid &&
    !draftStatus.dirty &&
    stored.experience === null &&
    stored.revision === 0 &&
    !stored.damaged;

  function onDraftChange(next: ReadingExperienceV1 | null, status: ReadingExperienceDraftStatus) {
    setExperience(next);
    setDraftStatus(status);
  }

  function saveExperience(next: ReadingExperienceV1, expectedRevision: number) {
    const form = new FormData();
    form.set("worldId", worldId);
    form.set("storyId", storyId);
    form.set("expectedRevision", String(expectedRevision));
    form.set("experience", JSON.stringify(next));

    startTransition(async () => {
      try {
        const result = await saveAuthorExperienceAction(null, form);
        setSaveResult(result);
        if (result?.ok) setStored({ experience: next, revision: result.revision, damaged: false });
      } catch {
        setSaveResult({ ok: false, error: "The reading experience did not save. Your changes are still here; try again." });
      }
    });
  }

  return (
    <div className={styles.panel}>
      <div className={styles.columns}>
        <ReadingExperienceForm
          storyTitle={storyTitle}
          genre={genre}
          plannedChapters={plannedChapters}
          worldKit={worldKit}
          recipes={recipes}
          customExperiences={customExperiences}
          bases={bases}
          worldDrafts={worldDrafts}
          saved={stored}
          readOnly={readOnly || published}
          pending={pending}
          error={saveError}
          stale={saveWasStale}
          serverErrors={serverErrors}
          onDraftEdit={() => setSaveResult(null)}
          onReload={() => router.refresh()}
          onDraftChange={onDraftChange}
          onSave={saveExperience}
        />
        <ReadingPreview storyTitle={storyTitle} genre={genre} worldKit={worldKit} experience={experience} openingText={openingText} stale={!draftStatus.valid} />
      </div>

      <section className={a.section} aria-labelledby="shelf">
        <h2 className={a.heading} id="shelf">
          Put it on the shelf
        </h2>
        {published ? (
          <p className={s.empty}>This story is on the shelf. Readers can begin it, as they begin any title.</p>
        ) : (
          <>
            {stored.damaged ? (
              <p className={a.problem} role="alert">
                The saved reading experience no longer passes its checks. Choose valid settings and save a replacement before publishing.
              </p>
            ) : null}
            {inheritedFallback ? (
              <p className={a.hint}>
                The world’s design no longer passes the save checks. You can still publish with the existing reader behavior; no story-specific experience will be saved.
              </p>
            ) : null}
            {recipes.length < 7 ? (
              <p className={a.hint}>Some reading samples are unavailable because they do not pass this story’s save checks.</p>
            ) : null}
            <div className={a.side}>
              <PublishStory
                key={stored.revision}
                worldId={worldId}
                storyId={storyId}
                hasCover={hasCover}
                experienceRevision={stored.revision}
                canPublish={canPublish}
                blockedReason={blockReason}
                onReload={() => router.refresh()}
              />
            </div>
          </>
        )}
      </section>
    </div>
  );
}
