"use client";

import { useId, useState, useSyncExternalStore, type ComponentProps, type Ref } from "react";
import styles from "./card.module.css";

type InputProps = Omit<ComponentProps<"input">, "className" | "id"> & {
  label: string;
  hint?: string;
  ref?: Ref<HTMLInputElement>;
};

/**
 * False until the page is live. A form with a password holds its submit button until then: a native submit before
 * hydration, or without scripts, must not carry the fields anywhere.
 */
export function useMounted() {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}

/** A printed blank: a label above, a ruled line to write on. */
export function Field({ label, hint, ref, ...input }: InputProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <div className={styles.blank}>
        <input id={id} ref={ref} className={styles.input} aria-describedby={hint ? hintId : undefined} {...input} />
      </div>
      {hint ? (
        <p id={hintId} className={styles.hint}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** Never named: the value is read from the ref, so no native submit can put it in a URL or a body. */
export function PasswordField({ label, hint, ref, ...input }: Omit<InputProps, "name">) {
  const id = useId();
  const hintId = `${id}-hint`;
  const [shown, setShown] = useState(false);
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <div className={styles.blank}>
        <input
          id={id}
          ref={ref}
          className={styles.input}
          type={shown ? "text" : "password"}
          autoCapitalize="none"
          spellCheck={false}
          aria-describedby={hint ? hintId : undefined}
          {...input}
        />
        <button
          type="button"
          className={styles.reveal}
          aria-controls={id}
          aria-label={`${shown ? "Hide" : "Show"} ${label.toLowerCase()}`}
          onClick={() => setShown((s) => !s)}
        >
          {shown ? "Hide" : "Show"}
        </button>
      </div>
      {hint ? (
        <p id={hintId} className={styles.hint}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** Always in the page, so a screen reader hears the message when it appears. */
export function Alert({ children }: { children?: string | null }) {
  return (
    <p role="alert" aria-live="assertive" className={styles.alert}>
      {children}
    </p>
  );
}

export function Notice({ children }: { children?: string | null }) {
  return (
    <p role="status" aria-live="polite" className={styles.notice}>
      {children}
    </p>
  );
}
