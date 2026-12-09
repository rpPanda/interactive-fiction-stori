"use client";

import { useActionState } from "react";
import { ask } from "./actions";
import { chooseRating, markWorldReady, takeOffShelf } from "./ready-actions";
import a from "./author.module.css";

function Problem({ error }: { error: string | undefined }) {
  return error ? (
    <p className={a.problem} role="alert">
      <strong>Not saved.</strong> {error}
    </p>
  ) : null;
}

export function RatingForm({ worldId, options, current, suggested }: { worldId: string; options: { value: string; label: string }[]; current: string | null; suggested: string | null }) {
  const [state, action, pending] = useActionState(chooseRating, null);
  return (
    <form action={action} aria-busy={pending} className={a.ratingForm}>
      <input type="hidden" name="worldId" value={worldId} />
      <fieldset>
        <legend className="visually-hidden">Who stories in this world are suitable for</legend>
        <div className={a.options}>
          {options.map((r) => (
            <label key={r.value} className={a.option}>
              <input type="radio" name="rating" value={r.value} defaultChecked={current === r.value} required />
              <b>{r.label}</b>
              {suggested === r.value ? <small>Our suggestion, from the reading above</small> : null}
            </label>
          ))}
        </div>
      </fieldset>
      <div className={a.actions}>
        <button type="submit" className={a.button} disabled={pending}>
          {pending ? "Saving…" : current ? "Change the rating" : "Use this rating"}
        </button>
        {state?.ok ? <span className={a.hint}>Saved.</span> : null}
      </div>
      <Problem error={state?.ok === false ? state.error : undefined} />
    </form>
  );
}

export function MarkReady({ worldId, name, missing }: { worldId: string; name: string; missing: string | null }) {
  const [state, action, pending] = useActionState(markWorldReady, null);
  return (
    <form action={action} aria-busy={pending} className={a.go}>
      <input type="hidden" name="worldId" value={worldId} />
      <button type="submit" className={a.button} disabled={pending || Boolean(missing)}>
        {pending ? "Marking…" : `Mark ${name} ready`}
      </button>
      {missing ? (
        <p className={a.hint}>
          <b>{missing}</b>
        </p>
      ) : null}
      <Problem error={state?.ok === false ? state.error : undefined} />
    </form>
  );
}

export function TakeOffShelf({ worldId, name }: { worldId: string; name: string }) {
  const [state, action, pending] = useActionState(takeOffShelf, null);
  return (
    <form action={action} aria-busy={pending} className={a.answer}>
      <input type="hidden" name="worldId" value={worldId} />
      <button type="submit" className={a.textButton} disabled={pending}>
        {pending ? "Taking it off…" : "Take it off the shelf"}
      </button>
      <p className={a.hint}>No new story begins in {name} until you mark it ready again. Stories already begun keep going.</p>
      <Problem error={state?.ok === false ? state.error : undefined} />
    </form>
  );
}

/** One field under the overview: an instruction the model turns into proposed changes, which wait for a yes. */
export function SayItForm({ worldId }: { worldId: string }) {
  const [state, action, pending] = useActionState(ask, null);
  return (
    <form action={action} aria-busy={pending} className={a.sayIt}>
      <input type="hidden" name="worldId" value={worldId} />
      <input type="hidden" name="back" value="questions" />
      <label className={a.field}>
        <span>Say it in your own words</span>
        <input name="instruction" required maxLength={1000} autoComplete="off" className={a.input} placeholder="e.g. Rosa is Rosalind Marsh, the younger sister; list her as Rosa Marsh." />
      </label>
      <button type="submit" className={a.button} disabled={pending}>
        {pending ? "Sending…" : "Send"}
      </button>
      <Problem error={state?.error} />
    </form>
  );
}
