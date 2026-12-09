"use server";

import { redirect } from "next/navigation";
import { acceptInvite, INVITE_PATH } from "@/src/auth/invites";
import { getSessionUser } from "@/src/auth/session";
import { viewerDb } from "@/src/viewer/queries";
import { editingEnabled } from "@/src/world/edits";

/** The signed-in account takes the invitation. A refusal goes back to the page, which says why from the invitation's own state. */
export async function accept(token: string): Promise<void> {
  const page = `${INVITE_PATH}${encodeURIComponent(String(token).slice(0, 64))}`;
  const user = await getSessionUser();
  if (!user) redirect(`/sign-in?next=${encodeURIComponent(page)}`);
  const done = await acceptInvite(viewerDb(), String(token), user);
  redirect(done.ok ? (editingEnabled() ? "/worlds" : "/") : page);
}
