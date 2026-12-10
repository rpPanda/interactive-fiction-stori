// Starts the A7 queue spike on the deployed site: a dummy job that waits and writes a heartbeat every step, so the rows show how
// long a queue consumer may run. It changes nothing else and calls no model.
//   bash -c 'source scripts/cloud/env.sh && npm run spike:queue -- --minutes 10'
// Options: --minutes <0.1-15> (default 10), --step-seconds <1-120> (default 30), --url <site> (default https://ifstori.website).
// WORK_SECRET comes from ~/.config/ifstori/deploy.env (scripts/cloud/env.sh loads it without printing it). Then npm run spike:report.
import { parseArgs } from "node:util";
import { SPIKE_STEP_SECONDS } from "@/src/spike/wallclock";

async function main() {
  const { values } = parseArgs({ options: { minutes: { type: "string" }, "step-seconds": { type: "string" }, url: { type: "string" } }, args: process.argv.slice(2).filter((a) => a !== "--") });
  const secret = process.env.WORK_SECRET;
  if (!secret) throw new Error("WORK_SECRET is not set: source scripts/cloud/env.sh first");
  const site = (values.url ?? process.env.SPIKE_URL ?? "https://ifstori.website").replace(/\/$/, "");
  const minutes = Number(values.minutes ?? 10);
  const stepSeconds = values["step-seconds"] === undefined ? undefined : Number(values["step-seconds"]);
  if (!Number.isFinite(minutes) || (stepSeconds !== undefined && !Number.isFinite(stepSeconds))) throw new Error("--minutes and --step-seconds take numbers");

  const response = await fetch(`${site}/internal/spike`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-work-secret": secret },
    body: JSON.stringify({ minutes, ...(stepSeconds === undefined ? {} : { stepSeconds }) }),
  });
  if (!response.ok) throw new Error(`${site}/internal/spike answered ${response.status}${response.status === 404 ? " (wrong secret, or the spike is not deployed)" : ""}`);
  const { runId } = (await response.json()) as { runId: string };
  console.log(`Queued run ${runId}: ${minutes} min, heartbeat every ${stepSeconds ?? SPIKE_STEP_SECONDS} s.`);
  console.log(`Read it after ${minutes} minutes (and again later, in case the consumer is redelivered):`);
  console.log(`  bash -c 'source scripts/cloud/env.sh && npm run spike:report -- ${runId}'`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
