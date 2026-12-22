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
  return (
    <Stage
      running="Password reset"
      heading="Choose a new password."
      lede={<p className={styles.lede}>Set a password for your ifstori account.</p>}
    >
      <Suspense fallback={<p role="status" className={styles.fine}>Preparing your reset form…</p>}>
        <ResetPasswordRoute searchParams={searchParams} />
      </Suspense>
    </Stage>
  );
}

async function ResetPasswordRoute({ searchParams }: Props) {
  const { token: value, error } = await searchParams;
  if (!passwordResetConfigured()) {
    return (
      <>
        <p className={styles.fine}>Password reset by email isn’t available here. Email hello@ifstori.website to ask for a reset.</p>
        <p className={styles.swap}>
          <Link href="/sign-in" className="textlink">
            Back to sign in
          </Link>
        </p>
      </>
    );
  }

  const token = typeof value === "string" && value.length > 0 && value.length <= 512 ? value : null;
  const invalid = error === "INVALID_TOKEN" || !token;
  return (
    <ResetPasswordForm token={token} invalid={invalid} />
  );
}
