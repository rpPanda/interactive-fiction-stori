// The story engine's long work (writing chapters, planning titles), started by the reader's journey. Server only.
// Locally it runs after the response, in this process. On Cloudflare Workers `after()` only gets 30 seconds, so the
// work goes to a queue instead, and the queue consumer runs it through app/internal/work/route.ts.
import { after } from "next/server";
import { z } from "zod";
import { cloudflareEnv } from "@/src/cloudflare/env";
import { drawPlatesForTitle } from "@/src/plates/draw";
import { askedTitle } from "@/src/story/ask";
import { planAsked, refillPool, storyDb, writeOn } from "@/src/story/service";

export const Work = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("write"), storyId: z.uuid() }),
  z.object({ kind: z.literal("begun"), storyId: z.uuid(), worldId: z.uuid() }),
  z.object({ kind: z.literal("refill"), worldId: z.uuid() }),
  z.object({ kind: z.literal("ask"), askKey: z.uuid() }),
]);
export type Work = z.infer<typeof Work>;

/** Runs the work to its end. The story functions catch and log their own failures. */
export async function runWork(work: Work): Promise<void> {
  switch (work.kind) {
    case "write":
      return writeOn(work.storyId);
    case "begun":
      await writeOn(work.storyId);
      return refillPool(work.worldId);
    case "refill":
      return refillPool(work.worldId);
    case "ask":
      return plan(work.askKey);
  }
}

/** Plans a waiting request; once it is a title, draws its cover picture (capped, and a no-op for a place already drawn). */
async function plan(askKey: string) {
  await planAsked(askKey);
  const asked = await askedTitle(storyDb(), askKey);
  if (asked?.status === "ready" && asked.title) await drawPlatesForTitle(storyDb(), asked.title.slug).catch((e: unknown) => console.error(`cover picture for ${asked.title!.slug} failed`, e));
}

const DEDUPE_MS = 60_000;
/** When each piece of work was last sent from this isolate: readers poll every few seconds, and one send is enough. */
const sent = new Map<string, number>();

function alreadySent(key: string): boolean {
  const now = Date.now();
  for (const [k, at] of sent) if (now - at >= DEDUPE_MS) sent.delete(k);
  if (sent.has(key)) return true;
  sent.set(key, now);
  return false;
}

/** Starts the work after the response: here, or through the queue on Cloudflare. */
export function later(work: Work): void {
  const queue = cloudflareEnv()?.WORK;
  if (!queue) {
    after(() => runWork(work));
    return;
  }
  const key = JSON.stringify(work);
  if (alreadySent(key)) return;
  after(() =>
    queue.send(work).catch((e: unknown) => {
      sent.delete(key);
      console.error(`could not queue ${work.kind} work`, e);
    }),
  );
}
