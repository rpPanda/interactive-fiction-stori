import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { passwordResetConfigured } from "@/src/auth/mail";
import styles from "../card.module.css";
import { ForgotPasswordForm } from "./form";
import { Stage } from "../stage";

export const metadata: Metadata = { title: "Forgot password" };

type Props = { searchParams: Promise<{ [key: string]: string | string[] | undefined }> };

export default function ForgotPasswordPage({ searchParams }: Props) {
  return (
    <Stage
      running="Password reset"
      heading="A way back to your books."
      lede={<p className={styles.lede}>Enter the email address on your account.</p>}
    >
      <Suspense fallback={<p role="status" className={styles.fine}>Preparing password reset…</p>}>
        <ForgotPasswordRoute searchParams={searchParams} />
      </Suspense>
    </Stage>
  );
}

async function ForgotPasswordRoute({ searchParams }: Props) {
  await searchParams;
  return passwordResetConfigured() ? (
    <ForgotPasswordForm />
  ) : (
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
