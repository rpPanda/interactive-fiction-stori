"use client";

import { useState, useTransition } from "react";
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
  selectedIllustrationChapters: number[];
  worldKit: AuthorExperienceView["worldKit"];
  recipes: ReadingExperienceRecipe[];
  customExperiences: Partial<Record<RecipeId, ReadingExperienceV1>>;
  bases: ReadingBase[];
  worldDrafts: WorldKitDraft[];
  saved: SavedExperience;
  readOnlyReason: string | null;
  openingText: string[];
  hasCover: boolean;
  published: boolean;
};

const NO_ISSUES: ReadingExperienceIssue[] = [];
const STALE_EXPERIENCE = "This story changed. Reload the saved version before publishing.";
const CLEAN_DRAFT_STATUS: ReadingExperienceDraftStatus = { dirty: false, valid: true, errors: NO_ISSUES };
type DraftSnapshot = { revision: number; experience: ReadingExperienceV1 | null; status: ReadingExperienceDraftStatus; policy: string; stale: boolean };
const draftPolicy = (published: boolean) => JSON.stringify([published]);

export function draftRevisionIsStale(revision: number, latestRevision: number, dirty: boolean, alreadyStale = false): boolean {
  return alreadyStale || (revision !== latestRevision && dirty);
}

/** A never-saved inherited design may fail today's save floor; publication still follows the existing fallback. */
export function readingExperiencePublishBlockReason(
  status: ReadingExperienceDraftStatus,
  saved: SavedExperience,
  staleDraft = false,
  saveWasStale = false,
): string | null {
  if (staleDraft || saveWasStale) return STALE_EXPERIENCE;
  if (saved.damaged) return "Save a replacement reading experience before publishing.";
  if (saved.unavailable && !status.dirty) return "Selected chapter illustrations are unavailable. Choose another picture mode and save it before publishing.";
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
  selectedIllustrationChapters,
  worldKit,
  recipes,
  customExperiences,
  bases,
  worldDrafts,
  saved: initialSaved,
  readOnlyReason,
  openingText,
  hasCover,
  published,
}: CandidateReadingExperienceProps) {
  const [storedOverride, setStoredOverride] = useState<SavedExperience | null>(null);
  const stored = storedOverride && storedOverride.revision > initialSaved.revision ? storedOverride : initialSaved;
  const [draftSnapshot, setDraftSnapshot] = useState<DraftSnapshot>(() => ({
    revision: initialSaved.revision,
    experience: initialSaved.experience,
    status: CLEAN_DRAFT_STATUS,
    policy: draftPolicy(published),
    stale: false,
  }));
  const samePolicy = draftSnapshot.policy === draftPolicy(published);
  const staleDraft = samePolicy && draftRevisionIsStale(draftSnapshot.revision, stored.revision, draftSnapshot.status.dirty, draftSnapshot.stale);
  const isDraftCurrent = draftSnapshot.revision === stored.revision || staleDraft;
  const experience = isDraftCurrent ? draftSnapshot.experience : stored.experience;
  const draftStatus = isDraftCurrent ? draftSnapshot.status : CLEAN_DRAFT_STATUS;
  const [saveResult, setSaveResult] = useState<ExperienceResult>(null);
  const [pending, startTransition] = useTransition();

  const serverErrors = saveResult?.ok === false ? (saveResult.errors ?? NO_ISSUES) : NO_ISSUES;
  const saveError = saveResult?.ok === false ? saveResult.error : null;
  const saveWasStale = saveError === STALE_EXPERIENCE;
  const blockReason = readOnlyReason ?? readingExperiencePublishBlockReason(draftStatus, stored, staleDraft, saveWasStale);
  const canPublish = !pending && !published && blockReason === null;
  const inheritedFallback =
    !draftStatus.valid &&
    !draftStatus.dirty &&
    stored.experience === null &&
    stored.revision === 0 &&
    !stored.damaged;

  function onDraftChange(next: ReadingExperienceV1 | null, status: ReadingExperienceDraftStatus) {
    setDraftSnapshot((current) => {
      const policy = draftPolicy(published);
      const stale = current.policy === policy && draftRevisionIsStale(current.revision, stored.revision, status.dirty, current.stale);
      return { revision: stale ? current.revision : stored.revision, experience: next, status, policy, stale };
    });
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
        if (result?.ok) {
          setStoredOverride({ experience: next, revision: result.revision, damaged: false, unavailable: false });
          setDraftSnapshot({
            revision: result.revision,
            experience: next,
            status: CLEAN_DRAFT_STATUS,
            policy: draftPolicy(published),
            stale: false,
          });
        }
      } catch {
        setSaveResult({ ok: false, error: "The reading experience did not save. Your changes are still here; try again." });
      }
    });
  }

  function reloadSavedVersion() {
    window.location.reload();
  }

  return (
    <div className={styles.panel}>
      <div className={styles.columns}>
        <ReadingExperienceForm
          storyTitle={storyTitle}
          genre={genre}
          plannedChapters={plannedChapters}
          selectedIllustrationChapters={selectedIllustrationChapters}
          worldKit={worldKit}
          recipes={recipes}
          customExperiences={customExperiences}
          bases={bases}
          worldDrafts={worldDrafts}
          saved={stored}
          published={published}
          readOnlyReason={readOnlyReason}
          pending={pending}
          error={saveError}
          stale={saveWasStale || staleDraft}
          serverErrors={serverErrors}
          onDraftEdit={() =>
            setSaveResult((current) =>
              current?.ok === false && current.error === STALE_EXPERIENCE ? current : null,
            )
          }
          onReload={reloadSavedVersion}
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
                worldId={worldId}
                storyId={storyId}
                hasCover={hasCover}
                experienceRevision={stored.revision}
                canPublish={canPublish}
                blockedReason={blockReason === STALE_EXPERIENCE ? null : blockReason}
                onReload={reloadSavedVersion}
              />
            </div>
          </>
        )}
      </section>
    </div>
  );
}
