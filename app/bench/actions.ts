"use server";

import { authorizeSuperadmin } from "@/src/auth/access";
import { findRun, revealed } from "./runs";
import type { Revealed } from "./types";

const RUN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The writers behind a run's lettered chapters. Kept off the page until the owner asks, so judging stays blind. */
export async function revealRun(runId: string): Promise<Revealed | null> {
  if (!(await authorizeSuperadmin()).ok) return null;
  if (typeof runId !== "string" || !RUN_ID.test(runId)) return null;
  const run = await findRun(runId);
  return run ? revealed(run) : null;
}
