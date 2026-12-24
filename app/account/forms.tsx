"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition, type FormEvent } from "react";
import { Alert, Notice, PasswordField, useMounted } from "../sign-in/fields";
import styles from "../sign-in/card.module.css";
import { explain, MIN_PASSWORD, NETWORK } from "../sign-in/messages";
import { authClient } from "@/src/auth/client";
import { signOutClearing, SIGN_OUT_UNSAVED, UnsavedBooksError } from "@/lib/library-sync";
import { requestEmailVerification } from "./actions";

const NOT_CURRENT = "That isn't your current password.";

export function EmailVerification({ verified, linkInvalid = false }: { verified: boolean; linkInvalid?: boolean }) {
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<string | null>(linkInvalid ? "That verification link is invalid or has expired. Send a new one." : null);

  if (verified) return <p className={styles.fine} role="status">Your email address is verified.</p>;

  return (
    <div>
      <p className={styles.fine}>Verify your email address to receive ready emails for stories you ask for.</p>
      <button
        type="button"
        className={styles.ghost}
        onClick={() => {
          setMessage(null);
          start(async () => {
            try {
              const result = await requestEmailVerification();
              setMessage(result.message);
            } catch {
              setMessage("We couldn't send the link. Try again later.");
            }
          });
        }}
        disabled={pending}
        aria-busy={pending}
        style={{ marginTop: "1rem" }}
      >
        Send verification link
      </button>
      {message ? <p className={styles.fine} role="status" aria-live="polite">{message}</p> : null}
    </div>
  );
}

export function ChangePassword() {
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const ready = useMounted();
  const current = useRef<HTMLInputElement>(null);
  const fresh = useRef<HTMLInputElement>(null);
  const again = useRef<HTMLInputElement>(null);

  function refuse(message: string, field: HTMLInputElement | null) {
    setDone(null);
    setError(message);
    field?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const typed = { current: current.current?.value ?? "", fresh: fresh.current?.value ?? "", again: again.current?.value ?? "" };
    if (!typed.current) return refuse("Enter your current password.", current.current);
    if (typed.fresh.length < MIN_PASSWORD) return refuse(`Use at least ${MIN_PASSWORD} characters for the new password.`, fresh.current);
    if (typed.fresh !== typed.again) return refuse("The two new passwords don't match.", again.current);

    setPending(true);
    setError(null);
    setDone(null);
    try {
      const { error } = await authClient.changePassword({
        currentPassword: typed.current,
        newPassword: typed.fresh,
        revokeOtherSessions: true,
      });
      setPending(false);
      if (error) {
        setError(error.code === "INVALID_PASSWORD" ? NOT_CURRENT : explain(error, NOT_CURRENT));
        current.current?.focus();
        return;
      }
      for (const field of [current, fresh, again]) if (field.current) field.current.value = "";
      setDone("Your password is changed. Any other browser where you were signed in is now signed out.");
    } catch {
      setPending(false);
      setError(NETWORK);
    }
  }

  return (
    <form className={styles.form} method="post" onSubmit={submit} noValidate aria-busy={pending}>
      <PasswordField ref={current} label="Current password" autoComplete="current-password" readOnly={pending} />
      <PasswordField
        ref={fresh}
        label="New password"
        autoComplete="new-password"
        hint={`At least ${MIN_PASSWORD} characters. Nothing else is required.`}
        readOnly={pending}
      />
      <PasswordField ref={again} label="New password again" autoComplete="new-password" readOnly={pending} />
      <p className={styles.fine}>Changing it signs you out of every other browser. This one stays signed in.</p>
      <Alert>{error}</Alert>
      <Notice>{done}</Notice>
      <button type="submit" className={`button ${styles.submit}`} disabled={pending || !ready}>
        Change password
      </button>
    </form>
  );
}

export function SignOutButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function out() {
    setPending(true);
    setError(null);
    try {
      await signOutClearing();
      router.refresh();
    } catch (error) {
      setPending(false);
      setError(error instanceof UnsavedBooksError ? SIGN_OUT_UNSAVED : NETWORK);
    }
  }

  return (
    <>
      <p className={styles.fine}>
        Signing out clears your editions and saved-for-later titles from this browser. Your synced editions and settings stay in your account; saved-for-later titles do not.
      </p>
      <Alert>{error}</Alert>
      <button type="button" className={styles.ghost} onClick={out} disabled={pending} style={{ marginTop: "1rem" }}>
        Sign out
      </button>
    </>
  );
}
