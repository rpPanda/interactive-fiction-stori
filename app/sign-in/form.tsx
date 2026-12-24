"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { authClient } from "@/src/auth/client";
import { landingAfterSignIn } from "@/src/auth/safe-next";
import { Alert, Field, Notice, PasswordField, useMounted } from "./fields";
import styles from "./card.module.css";
import { explain, MIN_PASSWORD, NETWORK } from "./messages";

const WRONG = "That email and password don't match.";

type Entry = "name" | "email" | "password";

/** Sign in and sign up share one form: they go through the HTTP route, where the rate limits are. */
export function AuthForm({
  mode,
  next,
  google,
  resetEnabled = false,
  resetSucceeded = false,
}: {
  mode: "sign-in" | "sign-up";
  next: string;
  google: boolean;
  resetEnabled?: boolean;
  resetSucceeded?: boolean;
}) {
  const router = useRouter();
  const target = landingAfterSignIn(next);
  const [error, setError] = useState<string | null>(null);
  const [invalid, setInvalid] = useState<Entry | null>(null);
  const [pending, setPending] = useState(false);
  const ready = useMounted();
  const name = useRef<HTMLInputElement>(null);
  const email = useRef<HTMLInputElement>(null);
  const password = useRef<HTMLInputElement>(null);
  const signUp = mode === "sign-up";
  const other = `${signUp ? "/sign-in" : "/sign-up"}${target === "/" ? "" : `?next=${encodeURIComponent(target)}`}`;
  const busy = pending ? (signUp ? "Creating account…" : "Signing in…") : null;

  function refuse(message: string, field: Entry) {
    setError(message);
    setInvalid(field);
    const input = { name, email, password }[field];
    input.current?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const typed = {
      name: name.current?.value.trim() ?? "",
      email: email.current?.value.trim() ?? "",
      password: password.current?.value ?? "",
    };
    if (signUp && !typed.name) return refuse("Tell us what to call you.", "name");
    if (!typed.email.includes("@")) {
      return refuse(signUp ? "Enter your email address." : "Enter the email address you signed up with.", "email");
    }
    if (!typed.password) return refuse("Enter your password.", "password");
    if (signUp && typed.password.length < MIN_PASSWORD) {
      return refuse(`Use at least ${MIN_PASSWORD} characters for the password.`, "password");
    }

    setPending(true);
    setError(null);
    setInvalid(null);
    try {
      const { error } = signUp
        ? await authClient.signUp.email({ name: typed.name, email: typed.email, password: typed.password, callbackURL: target })
        : await authClient.signIn.email({ email: typed.email, password: typed.password, callbackURL: target });
      if (error) {
        setPending(false);
        const message = explain(error, WRONG, !signUp);
        setError(message);
        if (!signUp) {
          setInvalid(message === WRONG ? "password" : null);
          password.current?.focus();
        }
        return;
      }
      router.push(target);
      router.refresh();
    } catch {
      setPending(false);
      setError(NETWORK);
    }
  }

  async function withGoogle() {
    if (pending) return;
    setPending(true);
    setError(null);
    setInvalid(null);
    try {
      const { error } = await authClient.signIn.social({ provider: "google", callbackURL: target });
      if (error) {
        setPending(false);
        setError(explain(error, "Google didn't let us in. Try again."));
      }
    } catch {
      setPending(false);
      setError(NETWORK);
    }
  }

  return (
    <>
      {!signUp && resetSucceeded ? <Notice>Your password has been reset. Sign in with your new password.</Notice> : null}
      <form className={styles.form} method="post" onSubmit={submit} noValidate aria-busy={pending}>
        {signUp ? (
          <Field ref={name} label="What should we call you?" type="text" autoComplete="name" readOnly={pending} aria-invalid={invalid === "name"} />
        ) : null}
        <Field
          ref={email}
          label="Email"
          type="email"
          inputMode="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          readOnly={pending}
          aria-invalid={invalid === "email"}
        />
        <PasswordField
          ref={password}
          label="Password"
          autoComplete={signUp ? "new-password" : "current-password"}
          hint={signUp ? `At least ${MIN_PASSWORD} characters. Nothing else is required.` : undefined}
          readOnly={pending}
          aria-invalid={invalid === "password"}
        />
        <Alert>{error}</Alert>
        <button type="submit" className={`button ${styles.submit}`} disabled={pending || !ready}>
          {busy ?? (signUp ? "Create account" : "Sign in")}
        </button>
      </form>

      {google ? (
        <div className={styles.more}>
          <button type="button" className={`textlink ${styles.action}`} onClick={withGoogle} disabled={pending}>
            Continue with Google
          </button>
        </div>
      ) : null}

      <p className={styles.swap}>
        <span>{signUp ? "Already have an account?" : "No account yet?"}</span>
        <Link href={other} className="textlink">
          {signUp ? "Sign in" : "Make one"}
        </Link>
      </p>
      {signUp ? null : resetEnabled ? (
        <p className={styles.fine}>
          <Link href="/sign-in/forgot-password" className="textlink">
            Forgot password?
          </Link>
        </p>
      ) : (
        <p className={styles.fine}>Forgot your password? Email hello@ifstori.website to ask for a reset.</p>
      )}
    </>
  );
}
