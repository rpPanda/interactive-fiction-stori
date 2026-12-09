"use client";

import { useActionState } from "react";
import { ask } from "../../actions";
import a from "../../author.module.css";
import q from "./questions.module.css";

/** An instruction in the author's own words; what comes of it returns to this page as questions. */
export function AskForm({ worldId, scope }: { worldId: string; scope: string }) {
  const [state, action, pending] = useActionState(ask, null);
  return (
    <form action={action} aria-busy={pending}>
      <input type="hidden" name="worldId" value={worldId} />
      <input type="hidden" name="back" value="questions" />
      <label className={a.field}>
        <span>Say it in your own words</span>
        <textarea name="instruction" required maxLength={1000} className={q.textarea} placeholder="e.g. Add a nickname for someone, or say who two names are the same person." />
      </label>
      <button type="submit" className={q.button} disabled={pending}>
        {pending ? "Sending…" : "Send"}
      </button>
      {state?.error ? (
        <p className={q.problem} role="alert">
          <strong>Not sent.</strong> {state.error}
        </p>
      ) : (
        <p className={a.hint}>
          {scope} We turn what you write into changes and bring them back here as questions. Nothing changes until you say yes to each.
        </p>
      )}
    </form>
  );
}
