import type { Metadata } from "next";
import Link from "next/link";
import { passwordResetConfigured } from "@/src/auth/mail";
import styles from "../card.module.css";
import { ForgotPasswordForm } from "./form";
import { Stage } from "../stage";

export const metadata: Metadata = { title: "Forgot password" };

export default function ForgotPasswordPage() {
  const enabled = passwordResetConfigured();
  return (
    <Stage
      running="Password reset"
      heading="A way back to your books."
      lede={<p className={styles.lede}>Enter the email address on your account.</p>}
    >
      {enabled ? (
        <ForgotPasswordForm />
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
