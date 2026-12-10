import { randomUUID } from "node:crypto";
import { authorizeSuperadmin } from "@/src/auth/access";
import { SPIKE_KIND, SpikeWork } from "@/src/spike/wallclock";
import { enqueue } from "@/src/work";
import { holdsWorkSecret } from "@/src/work/secret";

const DEFAULT_MINUTES = 10;
const Ask = SpikeWork.pick({ minutes: true, stepSeconds: true }).partial();

/**
 * Starts the A7 queue spike (src/spike): a dummy job that waits and writes heartbeats. Only the owner: whoever holds
 * WORK_SECRET (npm run spike:queue), or the signed-in superadmin. Readers, authors and anyone else get a 404, as they do on
 * /internal/work. It answers with the run's id; the heartbeats are read with npm run spike:report.
 */
export async function POST(request: Request) {
  if (!holdsWorkSecret(request) && !(await authorizeSuperadmin()).ok) return new Response("Not found", { status: 404 });
  const ask = Ask.safeParse(await request.json().catch(() => ({})));
  if (!ask.success) return new Response("Bad spike", { status: 400 });
  const work: SpikeWork = { kind: SPIKE_KIND, runId: randomUUID(), minutes: ask.data.minutes ?? DEFAULT_MINUTES, stepSeconds: ask.data.stepSeconds };
  await enqueue(work);
  return Response.json({ runId: work.runId });
}
