"use server";

import { getSessionUser } from "@/src/auth/session";
import { requestEmailVerification as request } from "@/src/auth/verification";
import { getAuthDatabase } from "@/src/auth/server";

export async function requestEmailVerification(): Promise<{ ok: boolean; message: string }> {
  const user = await getSessionUser();
  if (!user) return { ok: false, message: "Sign in to verify your email address." };

  const status = await request(getAuthDatabase(), user.id);
  switch (status) {
    case "sent":
      return { ok: true, message: "Check your inbox for a verification link." };
    case "verified":
      return { ok: true, message: "This email address is already verified." };
    case "rate-limited":
      return { ok: false, message: "Wait a little before requesting another link." };
    case "failed":
      return { ok: false, message: "We couldn't send the link. Try again later." };
    case "unavailable":
      return { ok: false, message: "Email verification isn't available right now." };
    default:
      return { ok: false, message: "We couldn't verify this account. Try again later." };
  }
}
