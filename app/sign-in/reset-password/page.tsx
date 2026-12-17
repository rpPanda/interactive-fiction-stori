import type { Metadata } from "next";
import styles from "../card.module.css";
import { Stage } from "../stage";
import { ResetPasswordForm } from "./form";

export const metadata: Metadata = {
  title: "Reset password",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

type Props = { searchParams: Promise<{ token?: string | string[]; error?: string | string[] }> };

export default async function ResetPasswordPage({ searchParams }: Props) {
  const { token: value, error } = await searchParams;
  const token = typeof value === "string" && value.length > 0 && value.length <= 512 ? value : null;
  const invalid = error === "INVALID_TOKEN" || !token;
  return (
    <Stage
      running="Password reset"
      heading="Choose a new password."
      lede={<p className={styles.lede}>Set a password for your ifstori account.</p>}
    >
      <ResetPasswordForm token={token} invalid={invalid} />
    </Stage>
  );
}
