import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { passwordResetConfigured } from "@/src/auth/mail";
import styles from "../card.module.css";
import { Stage } from "../stage";
import { ResetPasswordForm } from "./form";

export const metadata: Metadata = {
  title: "Reset password",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

type Props = { searchParams: Promise<{ token?: string | string[]; error?: string | string[] }> };

export default function ResetPasswordPage({ searchParams }: Props) {
  const enabled = passwordResetConfigured();
  return (
    <Stage
      running="Password reset"
      heading="Choose a new password."
      lede={<p className={styles.lede}>Set a password for your ifstori account.</p>}
    >
      {enabled ? (
        <Suspense fallback={<p role="status" className={styles.fine}>Preparing your reset form…</p>}>
          <ResetPasswordRoute searchParams={searchParams} />
        </Suspense>
      ) : (
        <>
          <p className={styles.fine}>Password reset by email isn’t available here. Ask the owner to reset your password.</p>
          <p className={styles.swap}>
            <Link href="/sign-in" className="textlink">
              Back to sign in
            </Link>
          </p>
        </>
      )}
    </Stage>
  );
}

async function ResetPasswordRoute({ searchParams }: Props) {
  const { token: value, error } = await searchParams;
  const token = typeof value === "string" && value.length > 0 && value.length <= 512 ? value : null;
  const invalid = error === "INVALID_TOKEN" || !token;
  return (
    <ResetPasswordForm token={token} invalid={invalid} />
  );
}
