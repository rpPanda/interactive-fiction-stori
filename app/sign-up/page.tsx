import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import styles from "../sign-in/card.module.css";
import { AuthForm } from "../sign-in/form";
import { Stage } from "../sign-in/stage";
import { landingAfterSignIn } from "@/src/auth/safe-next";
import { getSessionUser } from "@/src/auth/session";
import { signupOpen, siteSigninRequired } from "@/src/auth/site";

export const metadata: Metadata = { title: "Sign up" };

type Props = { searchParams: Promise<{ next?: string | string[] }> };

export default function SignUpPage({ searchParams }: Props) {
  return (
    <Suspense fallback={null}>
      <SignUp searchParams={searchParams} />
    </Suspense>
  );
}

async function SignUp({ searchParams }: Props) {
  const { next } = await searchParams;
  const target = landingAfterSignIn(Array.isArray(next) ? next[0] : next);
  if (await getSessionUser()) redirect(target);
  const signIn = `/sign-in${target === "/" ? "" : `?next=${encodeURIComponent(target)}`}`;

  if (!signupOpen()) {
    return (
      <Stage
        running="Sign up"
        heading="Sign-up is closed."
        band="adventure"
        lede={<p className={styles.lede}>Email hello@ifstori.website to ask for an account.</p>}
      >
        <Link href={signIn} className={`button ${styles.submit}`}>
          Sign in
        </Link>
      </Stage>
    );
  }

  const google = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
  return (
    <Stage
      running="Sign up"
      heading="A card of your own."
      band="adventure"
      lede={
        <>
          <p className={styles.lede}>
            {siteSigninRequired() ? "While we're in beta, reading takes an account." : "Reading stays open without an account."}{" "}
            <strong>Your editions and reading settings stay with your account on every browser you use.</strong>
          </p>
          <p className={styles.lede}>
            Editions saved in this browser move to your account when you sign up. Titles saved for later stay in this browser and are cleared when you sign out or switch accounts.
          </p>
        </>
      }
    >
      <AuthForm mode="sign-up" next={target} google={google} />
    </Stage>
  );
}
