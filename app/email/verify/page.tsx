import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import styles from "@/app/sign-in/card.module.css";
import { Stage } from "@/app/sign-in/stage";
import { parseEmailVerificationInput } from "@/src/auth/verification";
import { verifyEmail } from "./actions";

export const metadata: Metadata = { title: "Verify your email", referrer: "no-referrer" };

type Props = { searchParams: Promise<{ user?: string | string[]; token?: string | string[] }> };

export default function VerifyEmailPage({ searchParams }: Props) {
  return (
    <Suspense fallback={null}>
      <VerifyEmail searchParams={searchParams} />
    </Suspense>
  );
}

async function VerifyEmail({ searchParams }: Props) {
  const { user, token } = await searchParams;
  const input = parseEmailVerificationInput(Array.isArray(user) ? null : user, Array.isArray(token) ? null : token);

  return (
    <Stage
      running="Account"
      heading="One last step."
      lede={<p className={styles.lede}>Confirm the email address on your ifstori account.</p>}
    >
      {input ? (
        <form className={styles.form} action={verifyEmail}>
          <input type="hidden" name="user" value={input.userId} />
          <input type="hidden" name="token" value={input.token} />
          <button type="submit" className={`button ${styles.submit}`}>Verify email address</button>
          <p className={styles.fine}>This link can be used once and expires after one hour.</p>
        </form>
      ) : (
        <div>
          <p className={styles.fine}>This verification link is invalid or has expired.</p>
          <Link href="/account" className="textlink">Request another link</Link>
        </div>
      )}
    </Stage>
  );
}
