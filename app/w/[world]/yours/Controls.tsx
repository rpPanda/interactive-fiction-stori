"use client";

// The two things a reader may do to their own world: bring it onto the world's new edition, and start it again. Starting
// again ends what their stories did here, so it asks once, in place, before it does.
import { useState } from "react";
import { useFormStatus } from "react-dom";
import styles from "./yours.module.css";

type Action = () => Promise<void>;

function Submit({ children, pending, ink }: { children: string; pending: string; ink?: boolean }) {
  const { pending: busy } = useFormStatus();
  return (
    <button type="submit" className={ink ? "button" : `textlink ${styles.control}`} disabled={busy} aria-disabled={busy}>
      {busy ? pending : children}
    </button>
  );
}

/** `ink`: the page's one ink button, unless a story is suggested, whose ask is it. */
export function UpdateEdition({ update, ink = false }: { update: Action; ink?: boolean }) {
  return (
    <form action={update}>
      <Submit pending="Updating…" ink={ink}>
        Update to the new edition
      </Submit>
    </form>
  );
}

export function StartFresh({ startOver }: { startOver: Action }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button type="button" className={`textlink ${styles.control}`} onClick={() => setAsking(true)}>
        Start fresh
      </button>
    );
  }
  return (
    <form action={startOver} className={styles.sure}>
      <p role="alert">This sets aside everything your stories changed here. The stories stay in Your books.</p>
      <Submit pending="Starting fresh…">Yes, start fresh</Submit>
      <button type="button" className={`textlink ${styles.control}`} onClick={() => setAsking(false)} autoFocus>
        Keep it
      </button>
    </form>
  );
}
