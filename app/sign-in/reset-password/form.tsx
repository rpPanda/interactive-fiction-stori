"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { Alert, Notice, PasswordField, useMounted } from "../fields";
import styles from "../card.module.css";
import { MIN_PASSWORD, NETWORK, TOO_MANY } from "../messages";

const MAX_PASSWORD = 128;
const INVALID_LINK = "This reset link has expired or is invalid.";
const GENERIC = "Something went wrong on our side. Try again in a moment.";

export function ResetPasswordForm({ token, invalid }: { token: string | null; invalid: boolean }) {
  const router = useRouter();
  const password = useRef<HTMLInputElement>(null);
  const confirmation = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [expired, setExpired] = useState(invalid || !token);
  const [error, setError] = useState<string | null>(invalid || !token ? INVALID_LINK : null);
  const [status, setStatus] = useState<string | null>(null);
  const [passwordInvalid, setPasswordInvalid] = useState(false);
  const [confirmationInvalid, setConfirmationInvalid] = useState(false);
  const ready = useMounted();

  function refuse(message: string, field: HTMLInputElement | null, bothInvalid = false) {
    setStatus(null);
    setError(message);
    setPasswordInvalid(true);
    setConfirmationInvalid(bothInvalid);
    field?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !token) return;
    setError(null);
    setStatus(null);
    setPasswordInvalid(false);
    setConfirmationInvalid(false);
    const nextPassword = password.current?.value ?? "";
    const repeatedPassword = confirmation.current?.value ?? "";
    if (nextPassword.length < MIN_PASSWORD) return refuse(`Use at least ${MIN_PASSWORD} characters for the password.`, password.current);
    if (nextPassword.length > MAX_PASSWORD) return refuse(`Use no more than ${MAX_PASSWORD} characters for the password.`, password.current);
    if (nextPassword !== repeatedPassword) return refuse("Those passwords don’t match.", confirmation.current, true);

    setPending(true);
    setStatus("Updating your password…");
    try {
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ newPassword: nextPassword, token }),
      });
      if (response.status === 200) {
        setStatus(null);
        router.replace("/sign-in?reset=success");
        return;
      }
      if (response.status === 429) {
        setStatus(null);
        setError(TOO_MANY);
      } else if (response.status >= 500) {
        setStatus(null);
        setError(GENERIC);
      } else {
        setStatus(null);
        setExpired(true);
        setError(INVALID_LINK);
      }
    } catch {
      setStatus(null);
      setError(NETWORK);
    } finally {
      setPending(false);
    }
  }

  if (expired) {
    return (
      <>
        <Alert>{error}</Alert>
        <p className={styles.swap}>
          <span>Need another link?</span>
          <Link href="/sign-in/forgot-password" className="textlink">
            Request a new one
          </Link>
        </p>
      </>
    );
  }

  function edited() {
    setError(null);
    setStatus(null);
    setPasswordInvalid(false);
    setConfirmationInvalid(false);
  }

  return (
    <form className={styles.form} method="post" onSubmit={submit} noValidate aria-busy={pending}>
      <PasswordField
        ref={password}
        label="New password"
        autoComplete="new-password"
        hint={`At least ${MIN_PASSWORD} characters.`}
        maxLength={MAX_PASSWORD}
        readOnly={pending}
        aria-invalid={passwordInvalid}
        onChange={edited}
      />
      <PasswordField
        ref={confirmation}
        label="Confirm new password"
        autoComplete="new-password"
        readOnly={pending}
        aria-invalid={confirmationInvalid}
        onChange={edited}
      />
      <Alert>{error}</Alert>
      <Notice>{status}</Notice>
      <button type="submit" className={`button ${styles.submit}`} disabled={pending || !ready}>
        {pending ? "Updating…" : "Set new password"}
      </button>
    </form>
  );
}
