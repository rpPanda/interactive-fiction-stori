import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { landingAfterSignIn } from "@/src/auth/safe-next";
import { passwordResetConfigured } from "@/src/auth/mail";
import { getSessionUser } from "@/src/auth/session";
import { siteSigninRequired } from "@/src/auth/site";
import styles from "./card.module.css";
import { AuthForm } from "./form";
import { Stage } from "./stage";

export const metadata: Metadata = { title: "Sign in" };

type Props = { searchParams: Promise<{ next?: string | string[]; reset?: string | string[] }> };

export default function SignInPage({ searchParams }: Props) {
  return (
    <Suspense fallback={null}>
      <SignIn searchParams={searchParams} />
    </Suspense>
  );
}

async function SignIn({ searchParams }: Props) {
  const { next, reset } = await searchParams;
  const target = landingAfterSignIn(Array.isArray(next) ? next[0] : next);
  if (await getSessionUser()) redirect(target);
  const google = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
  const resetEnabled = passwordResetConfigured();
  const resetSucceeded = reset === "success";
  const titleDestination = target.startsWith("/t/");
  const verifying = target.startsWith("/email/verify");

  return (
    <Stage
      running="Sign in"
      heading="Back to your books."
      lede={
        <>
          {verifying ? <p className={styles.lede}>Sign in to confirm your email address.</p> : null}
          <p className={styles.lede}>
            {siteSigninRequired() ? "While we're in beta, reading takes an account." : "Reading stays open without an account."}{" "}
            <strong>Your editions and reading settings stay with your account on every browser you use.</strong>
          </p>
          {titleDestination ? (
            <p className={styles.lede}>After you sign in, you’ll return to this title if it’s open to you.</p>
          ) : null}
          <p className={styles.lede}>
            Editions saved in this browser move to your account when you sign in. Titles saved for later stay in this browser and are cleared when you sign out or switch accounts.
          </p>
        </>
      }
    >
      <AuthForm mode="sign-in" next={target} google={google} resetEnabled={resetEnabled} resetSucceeded={resetSucceeded} />
      <p className={styles.fine}>
        <Link href="/privacy" className="textlink">
          Privacy notice
        </Link>
      </p>
    </Stage>
  );
}
