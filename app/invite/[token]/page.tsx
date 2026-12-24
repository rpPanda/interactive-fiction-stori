import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import styles from "../../sign-in/card.module.css";
import { Stage } from "../../sign-in/stage";
import { inviteForToken, INVITE_PATH, type InviteStatus } from "@/src/auth/invites";
import { getSessionUser } from "@/src/auth/session";
import { viewerDb } from "@/src/viewer/queries";
import { accept } from "./actions";

// The link is a secret: it stays out of search results, and out of the Referer header on any link followed from here (strict-origin sends the site's address only, which a same-site form post still needs).
export const metadata: Metadata = { title: "Invitation", robots: { index: false, follow: false }, referrer: "strict-origin" };

type Props = { params: Promise<{ token: string }> };

export default function InvitePage({ params }: Props) {
  return (
    <Suspense fallback={null}>
      <Invitation params={params} />
    </Suspense>
  );
}

const GONE: Record<Exclude<InviteStatus, "pending">, string> = {
  used: "This invitation has been used.",
  expired: "This invitation has expired.",
  revoked: "This invitation was withdrawn.",
};

function Page({ heading, children, lede }: { heading: string; lede: ReactNode; children?: ReactNode }) {
  return (
    <Stage running="Invitation" heading={heading} band="adventure" kind="Author’s card" lede={<p className={styles.lede}>{lede}</p>}>
      {children ?? (
        <Link href="/" className={`button ${styles.submit}`}>
          Go to tonight’s titles
        </Link>
      )}
    </Stage>
  );
}

async function Invitation({ params }: Props) {
  const { token } = await params;
  const invite = await inviteForToken(viewerDb(), token);
  if (!invite) return <Page heading="This invitation isn’t valid." lede="The link is incomplete or wrong. Ask whoever sent it for a new one." />;
  if (invite.status !== "pending") {
    return <Page heading={GONE[invite.status]} lede="Ask whoever sent it for a new one. An invitation works once and lasts seven days." />;
  }

  const user = await getSessionUser();
  const here = encodeURIComponent(`${INVITE_PATH}${token}`);
  const lede = (
    <>
      Authors bring in a book and build a world that stories are told in. This invitation is for <strong>{invite.email}</strong>, and only that address can use it.
    </>
  );

  if (!user) {
    return (
      <Page heading="You’re invited to write here." lede={lede}>
        <p className={styles.fine}>Make an account with {invite.email}, or sign in if you already have one. You’ll come back here to accept.</p>
        <Link href={`/sign-up?next=${here}`} className={`button ${styles.submit}`}>
          Make an account
        </Link>
        <p className={styles.swap}>
          <span>Already have one?</span>
          <Link href={`/sign-in?next=${here}`} className="textlink">
            Sign in
          </Link>
        </p>
      </Page>
    );
  }

  if (user.email.toLowerCase() !== invite.email) {
    return (
      <Page heading="This invitation is for another address." lede={lede}>
        <p className={styles.fine}>You’re signed in as {user.email}. Sign out on your account page, then open the link again with {invite.email}.</p>
        <Link href="/account" className={`button ${styles.submit}`}>
          Your account
        </Link>
      </Page>
    );
  }

  return (
    <Page heading="You’re invited to write here." lede={lede}>
      <form action={accept.bind(null, token)}>
        <button type="submit" className={`button ${styles.submit}`}>
          Accept and become an author
        </button>
      </form>
    </Page>
  );
}
