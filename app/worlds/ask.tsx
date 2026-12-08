"use client";

import { useActionState } from "react";
import { ask } from "./actions";
import s from "./viewer.module.css";

/** One line under the masthead: an instruction for the model, which proposes changes for the builder to accept or reject. */
export function AskBar({ worldId, entity }: { worldId: string; entity?: { id: string; name: string } }) {
  const [state, action, pending] = useActionState(ask, null);
  return (
    <form action={action} className={s.ask} aria-busy={pending}>
      <input type="hidden" name="worldId" value={worldId} />
      {entity ? <input type="hidden" name="entityId" value={entity.id} /> : null}
      <label className={s.askField}>
        <span>Ask for a change{entity ? ` to ${entity.name}` : ""}</span>
        <input
          name="instruction"
          maxLength={1000}
          required
          autoComplete="off"
          className={s.input}
          placeholder={entity ? "e.g. Also goes by a nickname; describe them as the narrator" : "e.g. Merge the two entries for the same person"}
        />
      </label>
      <button type="submit" className={s.button} disabled={pending}>
        {pending ? "Sending…" : "Propose"}
      </button>
      {state?.error ? (
        <p className={s.status} role="alert">
          {state.error}
        </p>
      ) : (
        <p className={s.meta}>Nothing changes until you accept it under Proposals.</p>
      )}
    </form>
  );
}
