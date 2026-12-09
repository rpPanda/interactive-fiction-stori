"use client";

import { useActionState } from "react";
import { ask } from "./actions";
import s from "./viewer.module.css";

/**
 * One line under the masthead: an instruction for the model, which proposes changes for the builder to accept or reject.
 * On an author's page it speaks the author's words and what comes of it returns as Questions.
 */
export function AskBar({ worldId, entity, author = false }: { worldId: string; entity?: { id: string; name: string }; author?: boolean }) {
  const [state, action, pending] = useActionState(ask, null);
  return (
    <form action={action} className={s.ask} aria-busy={pending}>
      <input type="hidden" name="worldId" value={worldId} />
      {entity ? <input type="hidden" name="entityId" value={entity.id} /> : null}
      {author ? <input type="hidden" name="back" value="questions" /> : null}
      <label className={s.askField}>
        <span>
          {author ? `Something we got wrong${entity ? ` about ${entity.name}` : ""}? Say it in your own words` : `Ask for a change${entity ? ` to ${entity.name}` : ""}`}
        </span>
        <input
          name="instruction"
          maxLength={1000}
          required
          autoComplete="off"
          className={s.input}
          placeholder={
            author
              ? entity
                ? "e.g. Also goes by another name; is older than this says"
                : "e.g. Two of the names are the same person"
              : entity
                ? "e.g. Also goes by a nickname; describe them as the narrator"
                : "e.g. Merge the two entries for the same person"
          }
        />
      </label>
      <button type="submit" className={s.button} disabled={pending}>
        {pending ? "Sending…" : author ? "Send" : "Propose"}
      </button>
      {state?.error ? (
        <p className={s.status} role="alert">
          {state.error}
        </p>
      ) : (
        <p className={s.meta}>
          {author ? "We turn it into changes and bring them to you under Questions. Nothing changes until you say yes." : "Nothing changes until you accept it under Proposals."}
        </p>
      )}
    </form>
  );
}
