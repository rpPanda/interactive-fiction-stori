"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useEffect, useId, useRef, useState } from "react";
import { signOutClearing, SIGN_OUT_UNSAVED, UnsavedBooksError } from "@/lib/library-sync";
import { NETWORK } from "@/app/sign-in/messages";
import { authClient } from "@/src/auth/client";
import { mayAuthor, roleOf } from "@/src/auth/roles";
import { safeNext } from "@/src/auth/safe-next";
import styles from "./AccountMenu.module.css";

/** Sign in, or the signed-in reader's name with a small menu. Nothing shows until the session is known. */
export function AccountMenu() {
  return (
    <Suspense fallback={<span className={styles.holder} aria-hidden="true" />}>
      <Menu />
    </Suspense>
  );
}

function Menu() {
  const { data, error: sessionError, isPending } = authClient.useSession();
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signedOutId, setSignedOutId] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const known = data?.user;
  // After a sign-out a failed check keeps the old session, so the account just left is not shown again.
  const staleSession = known !== undefined && known.id === signedOutId;
  const user = staleSession ? undefined : known;
  // A failed check (the rate limit, a dropped connection) says nothing about the session: show the reader if it is known, nothing otherwise, never "Sign in".
  if (isPending || (sessionError && !user && !staleSession)) return <span className={styles.holder} aria-hidden="true" />;

  if (!user) {
    const here = safeNext(`${pathname}${window.location.search}`);
    return (
      <Link href={here === "/" ? "/sign-in" : `/sign-in?next=${encodeURIComponent(here)}`} className={`textlink ${styles.signin}`}>
        Sign in
      </Link>
    );
  }

  // The session carries the role Better Auth reads from the account row. Hiding a link is a courtesy: every author page checks the role itself.
  const role = roleOf((user as { role?: unknown }).role);

  async function signOut() {
    setLeaving(true);
    setError(null);
    try {
      await signOutClearing();
      setSignedOutId(known?.id ?? null);
      setOpen(false);
      router.refresh();
    } catch (failure) {
      setError(failure instanceof UnsavedBooksError ? SIGN_OUT_UNSAVED : NETWORK);
    } finally {
      setLeaving(false);
    }
  }

  return (
    <div
      ref={root}
      className={styles.root}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          setOpen(false);
          trigger.current?.focus();
        }
      }}
      onBlur={(event) => {
        if (!root.current?.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        ref={trigger}
        type="button"
        className={styles.trigger}
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={`Account, ${user.name}`}
        onClick={() => setOpen((o) => !o)}
      >
        <span className={styles.name}>{user.name}</span>
      </button>
      {open ? (
        <ul id={menuId} className={styles.menu}>
          <li>
            <Link href="/books" onClick={() => setOpen(false)}>
              Your books
            </Link>
          </li>
          {mayAuthor(role) ? (
            <li>
              <Link href="/worlds" onClick={() => setOpen(false)}>
                Worlds you build
              </Link>
            </li>
          ) : null}
          {role === "superadmin" ? (
            <li>
              <Link href="/admin" onClick={() => setOpen(false)}>
                Authors
              </Link>
            </li>
          ) : null}
          <li>
            <Link href="/account" onClick={() => setOpen(false)}>
              Account
            </Link>
          </li>
          <li>
            <Link href="/settings" onClick={() => setOpen(false)}>
              Settings
            </Link>
          </li>
          {error ? (
            <li role="alert" className={styles.error}>
              {error}
            </li>
          ) : null}
          <li>
            <button type="button" onClick={signOut} disabled={leaving}>
              Sign out
            </button>
          </li>

        </ul>
      ) : null}
    </div>
  );
}
