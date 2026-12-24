import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import styles from "../sign-in/card.module.css";
import { Stage } from "../sign-in/stage";
import { ROLE_WORDS } from "@/src/auth/roles";
import { getSessionUser } from "@/src/auth/session";
import { ChangePassword, EmailVerification, SignOutButton } from "./forms";

export const metadata: Metadata = { title: "Account" };

export default function AccountPage({ searchParams }: { searchParams: Promise<{ verification?: string | string[] }> }) {
  return (
    <Suspense fallback={null}>
      <Account searchParams={searchParams} />
    </Suspense>
  );
}

async function Account({ searchParams }: { searchParams: Promise<{ verification?: string | string[] }> }) {
  const { verification } = await searchParams;
  const user = await getSessionUser();
  if (!user) redirect("/sign-in?next=%2Faccount");

  return (
    <Stage
      running="Account"
      heading="Your card."
      menu
      lede={
        <>
          <p className={styles.lede}>
            Your editions and reading settings are kept under this account, on every browser you sign in from. Titles saved for later stay in the browser where you saved them.
          </p>
          <p className={styles.fine}>
            <Link href="/settings" className="textlink">
              Your own key
            </Link>
          </p>
        </>
      }
    >
      <dl className={styles.entries}>
        <div>
          <dt>Name</dt>
          <dd>{user.name}</dd>
        </div>
        <div>
          <dt>Email</dt>
          <dd>{user.email}</dd>
        </div>
        <div>
          <dt>Role</dt>
          <dd>{ROLE_WORDS[user.role]}</dd>
        </div>
      </dl>

      <section className={styles.section} aria-labelledby="email-heading">
        <h2 id="email-heading">Email verification</h2>
        <EmailVerification verified={user.emailVerified} linkInvalid={verification === "invalid"} />
      </section>

      <section className={styles.section} aria-labelledby="password-heading">
        <h2 id="password-heading">Change password</h2>
        <ChangePassword />
      </section>

      <section className={styles.section} aria-labelledby="out-heading">
        <h2 id="out-heading">Sign out</h2>
        <SignOutButton />
      </section>

      <section className={styles.section} aria-labelledby="delete-heading">
        <h2 id="delete-heading">Delete your account</h2>
        <p>To delete your account, email <a href="mailto:hello@ifstori.website">hello@ifstori.website</a> from the address on it. We delete it by hand, so it is not instant.</p>
      </section>

      <p className={styles.fine}>
        <Link href="/privacy" className="textlink">
          Privacy notice
        </Link>
      </p>
    </Stage>
  );
}
