"use client";

import { useActionState, useState } from "react";
import { drawAuthorStoryCoverAction, publishAuthorStoryAction, requestAuthorStoryAction, type AuthorStoryResult } from "../../author-story-actions";
import a from "../../author.module.css";
import s from "./stories.module.css";

type Option = { value: string; label: string };

function Problem({ error, lead }: { error: string | undefined; lead: string }) {
  return error ? (
    <p className={a.problem} role="alert">
      <strong>{lead}</strong> {error}
    </p>
  ) : null;
}

export function StoryAsk({ worldId, genres, tones }: { worldId: string; genres: Option[]; tones: Option[] }) {
  const [state, action, pending] = useActionState(requestAuthorStoryAction, null);
  // A new request gets a new form, so a story asked for is not asked for again by a second press.
  return <AskFields key={state?.ok ? state.id : "fresh"} worldId={worldId} genres={genres} tones={tones} state={state} action={action} pending={pending} />;
}

function AskFields({ worldId, genres, tones, state, action, pending }: { worldId: string; genres: Option[]; tones: Option[]; state: AuthorStoryResult; action: (payload: FormData) => void; pending: boolean }) {
  const [premise, setPremise] = useState("");
  const [requestKey] = useState(() => crypto.randomUUID());
  return (
    <form action={action} aria-busy={pending} className={s.form}>
      <input type="hidden" name="worldId" value={worldId} />
      <input type="hidden" name="requestKey" value={requestKey} />
      <label className={a.field}>
        <span>Premise</span>
        <input name="premise" required maxLength={300} value={premise} onChange={(e) => setPremise(e.target.value)} autoComplete="off" className={a.input} aria-describedby="premise-count" placeholder="e.g. A lodger who reads other people's letters" />
      </label>
      <p id="premise-count" className={a.hint}>
        {premise.length} of 300 letters, on one line.
      </p>
      <div className={s.choices}>
        <label className={a.field}>
          <span>Genre</span>
          <select name="genre" className={s.select} defaultValue={genres[0]?.value}>
            {genres.map((g) => (
              <option key={g.value} value={g.value}>
                {g.label}
              </option>
            ))}
          </select>
        </label>
        <label className={a.field}>
          <span>Tone</span>
          <select name="tone" className={s.select} defaultValue="">
            {tones.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className={s.actions}>
        <button type="submit" className={a.button} disabled={pending}>
          {pending ? "Asking…" : "Ask for a story"}
        </button>
        <p className={a.hint}>A short story is planned, then written. It is paid for with your own key, or the site&apos;s keys if you have been given them.</p>
      </div>
      {state?.ok ? (
        <p className={a.hint} role="status">
          Asked. It is planned and written in the background; you can leave this page and come back to it here.
        </p>
      ) : null}
      <Problem error={state?.ok === false ? state.error : undefined} lead="Not asked." />
    </form>
  );
}

export function DrawStoryCover({ worldId, storyId }: { worldId: string; storyId: string }) {
  const [state, action, pending] = useActionState(drawAuthorStoryCoverAction, null);
  return (
    <form action={action} aria-busy={pending} className={s.publish}>
      <input type="hidden" name="worldId" value={worldId} />
      <input type="hidden" name="storyId" value={storyId} />
      <button type="submit" className={a.button} disabled={pending}>
        {pending ? "Drawing…" : "Draw a cover image"}
      </button>
      <p className={a.hint}>Each draw uses the existing image budget and your key if available. A successful cover is not redrawn; if a draw fails, you can try again or publish type-only.</p>
      {state?.ok ? <p className={a.hint} role="status">The cover is ready to review below.</p> : null}
      <Problem error={state?.ok === false ? state.error : undefined} lead="No cover drawn." />
    </form>
  );
}

const STALE_EXPERIENCE = "This story changed. Reload the saved version before publishing.";

export function PublishStory({
  worldId,
  storyId,
  hasCover,
  experienceRevision,
  canPublish,
  blockedReason,
  onReload,
}: {
  worldId: string;
  storyId: string;
  hasCover: boolean;
  experienceRevision: number;
  canPublish: boolean;
  blockedReason: string | null;
  onReload?: () => void;
}) {
  const [state, action, pending] = useActionState(publishAuthorStoryAction, null);
  const stale = state?.ok === false && state.error === STALE_EXPERIENCE;
  return (
    <form action={action} aria-busy={pending} className={s.publish}>
      <input type="hidden" name="worldId" value={worldId} />
      <input type="hidden" name="storyId" value={storyId} />
      <input type="hidden" name="experienceRevision" value={experienceRevision} />
      <fieldset className={s.coverChoice}>
        <legend>Cover for readers</legend>
        {hasCover ? (
          <>
            <label className={s.choice}>
              <input type="radio" name="coverChoice" value="include" required />
              Include this exact cover image
            </label>
            <label className={s.choice}>
              <input type="radio" name="coverChoice" value="without" />
              Publish type-only
            </label>
          </>
        ) : (
          <label className={s.choice}>
            <input type="radio" name="coverChoice" value="without" required />
            Publish type-only, without a cover image
          </label>
        )}
      </fieldset>
      <button type="submit" className={a.button} disabled={pending || !canPublish}>
        {pending ? "Putting it on the shelf…" : "Publish to shelf"}
      </button>
      {blockedReason ? (
        <p className={a.hint} role="status">
          {blockedReason}
        </p>
      ) : null}
      <p className={a.hint}>Once it is on the shelf, readers can begin it, as they begin any title.</p>
      <Problem error={state?.ok === false ? state.error : undefined} lead="Not on the shelf." />
      {stale && onReload ? (
        <button type="button" className={a.link} onClick={onReload}>
          Reload the saved version
        </button>
      ) : null}
    </form>
  );
}
