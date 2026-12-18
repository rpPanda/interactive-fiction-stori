"use server";

import { z } from "zod";
import { getSessionUser } from "@/src/auth/session";
import { storyDb } from "@/src/story/service";
import { cancelAskedReadyNotice as cancel } from "@/src/story/ready-notice";

export async function cancelReadyNotice(askKey: string): Promise<boolean> {
  if (!z.uuid().safeParse(askKey).success) return false;
  const user = await getSessionUser();
  if (!user) return false;
  return cancel(storyDb(), askKey, user.id);
}
