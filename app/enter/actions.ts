"use server";

import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { gatePassphrase, nextPath, PASS_COOKIE, PASS_MAX_AGE_SECONDS, passToken, validPass } from "@/src/gate";

export type EnterResult = { error: string } | null;

const WRONG_PASSPHRASE_WAIT_MS = 500;

/** Checks the passphrase against the server's; the right one sets the cookie and goes on, a wrong one waits a moment first. */
export async function enter(_: EnterResult, form: FormData): Promise<EnterResult> {
  const passphrase = gatePassphrase();
  if (!passphrase) notFound();
  const given = form.get("passphrase");
  const token = typeof given === "string" ? await passToken(given) : "";
  if (!(await validPass(token))) {
    await new Promise((resolve) => setTimeout(resolve, WRONG_PASSPHRASE_WAIT_MS));
    return { error: "That isn’t the passphrase." };
  }
  (await cookies()).set(PASS_COOKIE, token, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: PASS_MAX_AGE_SECONDS });
  redirect(nextPath(form.get("next")));
}
