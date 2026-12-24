"use client";

import { useActionState, useId } from "react";
import a from "../../worlds/author.module.css";
import s from "../admin.module.css";
import { takeDownReportedWorld, type Moderated } from "./actions";

/**
 * Takes down a whole world from one of its reports. The checkbox is the explicit scope confirmation: it is required in the browser,
 * the explanation is read with it, and the server refuses the takedown unless the same scope and confirmation come with it.
 */
export function TakeDownForm({ id, worldName }: { id: string; worldName: string }) {
  const [state, run, pending] = useActionState(takeDownReportedWorld, null);
  const explain = useId();
  return (
    <form action={run} aria-busy={pending} className={s.stack}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="scope" value="whole-world" />
      <label className={a.field}>
        <input type="checkbox" name="confirm" value="yes" required aria-describedby={explain} />
        <span>Take down the whole world “{worldName}”</span>
      </label>
      <p id={explain} className={a.hint}>
        This closes every story in “{worldName}” to readers, not only the one reported. Each story is kept, and the world comes back from Taken down.
      </p>
      <button type="submit" className={a.button} disabled={pending}>
        Take down the whole world
      </button>
      {state && "error" in state ? (
        <span className={a.problem} role="alert">
          {state.error}
        </span>
      ) : null}
      {state && "done" in state ? (
        <span className={a.hint} role="status">
          {state.done}
        </span>
      ) : null}
    </form>
  );
}

/** One moderation button for one row: the action it names, with what it did or why it could not. */
export function ModerateButton({ id, label, action, hint }: { id: string; label: string; action: (prev: Moderated, form: FormData) => Promise<Moderated>; hint: string }) {
  const [state, run, pending] = useActionState(action, null);
  return (
    <form action={run} aria-busy={pending} className={s.actions}>
      <input type="hidden" name="id" value={id} />
      <button type="submit" className={s.quiet} disabled={pending} aria-label={`${label}: ${hint}`}>
        {label}
      </button>
      {state && "error" in state ? (
        <span className={a.problem} role="alert">
          {state.error}
        </span>
      ) : null}
      {state && "done" in state ? <span className={a.hint} role="status">{state.done}</span> : null}
    </form>
  );
}
