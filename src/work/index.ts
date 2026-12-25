// The story engine's long work (writing chapters, planning titles), started by the reader's journey. Server only.
// Locally it runs after the response, in this process. On Cloudflare Workers `after()` only gets 30 seconds, so the
// work goes to a queue instead, and the queue consumer runs it through app/internal/work/route.ts. A book's build is
// one such piece of work ("build"): the runner holds a lease on the job, so a message that arrives twice, or after the
// build was taken up elsewhere, finds nothing to do.
import { after } from "next/server";
import { z } from "zod";
import { drawMemoryArt } from "@/src/art/memory-draw";
import { buildIsIdle, resumeIfIdle, runJob } from "@/src/builder/job";
import type { Db } from "@/src/db";
import { cloudflareEnv } from "@/src/cloudflare/env";
import { safeMessage } from "@/src/llm/redact";
import { drawPlates } from "@/src/plates/draw";
import { runAskWork } from "@/src/story/ask";
import { beatsInto, runWallclockSpike, SPIKE_KIND, SpikeWork } from "@/src/spike/wallclock";
import { advanceAuthorStory, askBudgetBlock, drawAskedCover, drawEditionFrontispiece, drawPartHeadpieces, planAsked, refillPool, storyDb, writeOn } from "@/src/story/service";

export const Work = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("write"), storyId: z.uuid() }),
  z.object({ kind: z.literal("begun"), storyId: z.uuid(), worldId: z.uuid() }),
  z.object({ kind: z.literal("refill"), worldId: z.uuid(), genre: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/).optional() }),
  z.object({ kind: z.literal("plates"), worldId: z.uuid() }),
  z.object({ kind: z.literal("ask"), askKey: z.uuid() }),
  z.object({ kind: z.literal("author"), authorStoryId: z.uuid() }),
  z.object({ kind: z.literal("build"), jobId: z.uuid() }),
  z.object({ kind: z.literal("frontispiece"), storyId: z.uuid() }),
  z.object({ kind: z.literal("headpieces"), storyId: z.uuid() }),
  z.object({ kind: z.literal("memory"), storyId: z.uuid(), chapter: z.number().int().positive() }),
  SpikeWork,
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
      await refillPool(work.worldId, undefined, work.genre ? [{ genre: work.genre, length: "short" }] : undefined);
      if (cloudflareEnv()?.WORK) await enqueue({ kind: "plates", worldId: work.worldId });
      return;
    case "plates": {
      const report = await drawPlates(storyDb(), { worldId: work.worldId, limit: 5 });
      // A picture that failed is thrown so the queue tries it again. A run stopped by its limit, the cap or a changed world,
      // and a title with nothing to draw from, are outcomes the queue must not repeat.
      if (report.failed.length) throw new Error(`cover pictures failed: ${JSON.stringify(report.failed.map((f) => f.error))}`);
      return;
    }
    case "ask":
      return runAskWork(storyDb(), work.askKey, plan, askBudgetBlock);
    case "author":
      return authorStory(work.authorStoryId);
    case "frontispiece":
      return drawEditionFrontispiece(work.storyId);
    case "headpieces":
      return drawPartHeadpieces(work.storyId);
    case "memory":
      return drawMemoryArt(storyDb(), work.storyId, work.chapter);
    case "build":
      return runJob(storyDb(), work.jobId);
    case SPIKE_KIND:
      await runWallclockSpike(work, beatsInto(storyDb()));
      return;
  }
}

/** Plans and writes an author's candidate story; a planning try that failed is run again while tries are left (author-story.ts). */
async function authorStory(authorStoryId: string) {
  let next: "done" | "retry";
  do next = await advanceAuthorStory(authorStoryId);
  while (next === "retry");
}

/** Plans a waiting request; once it is a title, draws its cover picture as its owner (capped, and a no-op for a place already drawn). */
async function plan(askKey: string) {
  await planAsked(askKey);
  await drawAskedCover(askKey);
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
      console.error(`could not queue ${work.kind} work`, safeMessage(e));
    }),
  );
}

/**
 * Sends the work now and says whether it was sent: a consumer that hands the rest of its job to the next message needs to
 * know it went. Here, with no queue, it runs after the response.
 */
export async function enqueue(work: Work): Promise<void> {
  const queue = cloudflareEnv()?.WORK;
  if (!queue) {
    after(() => runWork(work));
    return;
  }
  await queue.send(work);
}

/**
 * Sets a build going if nothing is working on it. Here that is this process; on Cloudflare the queue, because a runner
 * left running after a response is stopped with it. The reading page calls this on every poll, so a build whose runner
 * was lost (a consumer cut off at its time limit) is queued again.
 */
export async function startBuildRunner(db: Db, jobId: string): Promise<void> {
  if (!cloudflareEnv()?.WORK) {
    await resumeIfIdle(db, jobId);
    return;
  }
  if (await buildIsIdle(db, jobId)) later({ kind: "build", jobId });
}
