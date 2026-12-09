"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { notQuite } from "../../actions";
import s from "../../viewer.module.css";
import p from "./people.module.css";

/** "Not quite" under a line of a page: say what is off, and the change we propose waits for the author to keep or skip. */
export function NotQuite({ worldId, entityId, kind, field, label }: { worldId: string; entityId: string; kind: string; field: string; label: string }) {
  const [state, action, pending] = useActionState(notQuite, null);
  const [open, setOpen] = useState(false);
  if (state && "sent" in state) {
    return (
      <p className={p.sent} aria-live="polite">
        Sent. What we propose waits for you to keep or skip.{" "}
        <Link href={`/worlds/${worldId}/questions`} className={p.link}>
          See it
        </Link>
      </p>
    );
  }
  if (!open) {
    return (
      <button type="button" className={s.textButton} onClick={() => setOpen(true)}>
        Not quite
      </button>
    );
  }
  return (
    <form action={action} className={p.ask} aria-busy={pending}>
      <input type="hidden" name="worldId" value={worldId} />
      <input type="hidden" name="entityId" value={entityId} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="field" value={field} />
      <label className={s.field}>
        <span>What isn’t quite right about “{label}”?</span>
        <textarea name="said" required maxLength={500} rows={3} className={s.input} autoFocus />
      </label>
      <div className={p.actions}>
        <button type="submit" className={s.button} disabled={pending}>
          {pending ? "Sending…" : "Send"}
        </button>
        <button type="button" className={s.textButton} onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
      {state && "error" in state ? (
        <p className={s.status} role="alert">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
