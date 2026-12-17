"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { Alert, Field, Notice, useMounted } from "../fields";
import styles from "../card.module.css";
import { NETWORK, TOO_MANY } from "../messages";

const RESET_REQUEST_MESSAGE = "If there’s an account for that address, we’ll send a reset link.";
const GENERIC = "Something went wrong on our side. Try again in a moment.";

export function ForgotPasswordForm() {
  const email = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [emailInvalid, setEmailInvalid] = useState(false);
  const ready = useMounted();

  function refuse(message: string) {
    setStatus(null);
    setError(message);
    setEmailInvalid(true);
    email.current?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const address = email.current?.value.trim() ?? "";
    if (!address || !address.includes("@")) return refuse("Enter a valid email address.");

    setPending(true);
    setError(null);
    setEmailInvalid(false);
    setStatus("Sending request…");
    try {
      const response = await fetch("/api/auth/request-password-reset", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: address }),
      });
      if (response.status === 200) setStatus(RESET_REQUEST_MESSAGE);
      else {
        setStatus(null);
        setError(response.status === 429 ? TOO_MANY : response.status >= 500 ? GENERIC : "Enter a valid email address.");
      }
    } catch {
      setStatus(null);
      setError(NETWORK);
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <form className={styles.form} method="post" onSubmit={submit} noValidate aria-busy={pending}>
        <Field
          ref={email}
          label="Email"
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          readOnly={pending}
          aria-invalid={emailInvalid}
        />
        <Alert>{error}</Alert>
        <Notice>{status}</Notice>
        <button type="submit" className={`button ${styles.submit}`} disabled={pending || !ready}>
          {pending ? "Sending…" : "Send reset link"}
        </button>
      </form>
      <p className={styles.swap}>
        <Link href="/sign-in" className="textlink">
          Back to sign in
        </Link>
      </p>
    </>
  );
}
