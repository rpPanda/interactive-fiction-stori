"use server";

import { z } from "zod";
import type { Cloth } from "@/lib/cloth";
import { worldListed } from "@/src/publishing/visibility";
import { getSessionUser } from "@/src/auth/session";
import { storyDb } from "@/src/story/service";
import { readySlugged } from "@/src/story/titles";
import { cancelAskedReadyNotice as cancel } from "@/src/story/ready-notice";

export async function cancelReadyNotice(askKey: string): Promise<boolean> {
  if (!z.uuid().safeParse(askKey).success) return false;
  const user = await getSessionUser();
  if (!user) return false;
  return cancel(storyDb(), askKey, user.id);
}

/** The cloth of each listed world, by the name an edition kept of it. Listed worlds only: their names and colours are already public. */
export async function worldClothsByName(): Promise<Record<string, Cloth>> {
  return Object.fromEntries((await readySlugged(storyDb())).filter(worldListed).map((w) => [w.name, w.cloth]));
}
