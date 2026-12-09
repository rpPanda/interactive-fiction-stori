"use client";

import { useActionState } from "react";
import { enter } from "./actions";
import styles from "./enter.module.css";

export function EnterForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(enter, null);
  return (
    <form action={action} className={styles.form} aria-busy={pending}>
      <input type="hidden" name="next" value={next} />
      <label className={styles.field}>
        <span>Passphrase</span>
        <input type="password" name="passphrase" autoComplete="current-password" autoFocus required className={styles.input} />
      </label>
      {state ? (
        <p className={styles.problem} role="alert">
          {state.error}
        </p>
      ) : null}
      <button type="submit" className="button" disabled={pending}>
        Enter
      </button>
    </form>
  );
}
