// Usage: npm run build-book -- --file <book.txt|book.md> --rights wrote_it|permission|public_domain_us [--title "..."] [--author "..."] [--cap 2]
//        npm run build-book -- --job <job id> [--retry] [--more <extra dollars>]
// Brings a book in, then builds its world in one run: survey, profile, relationships, frame, facts, chronology, derive,
// look drafts. With --job it resumes a build that stopped; --more raises the cap of a paused or stopped one by that much,
// --retry gives a failed one another go. Spends on models: it needs the provider keys and keeps to the cap.
import { lockToLocalDatabase } from "@/src/db/local-only";
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { carryOn, estimateForWork, ingestUpload, isRightsAnswer, jobProgress, runJob, startBuild, suggestFromUpload, tryAgain } from "@/src/builder/job";
import { startTelemetry } from "@/src/telemetry";

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const stopTelemetry = startTelemetry("edition-of-one-build-book");
  const { values } = parseArgs({
    options: {
      file: { type: "string" },
      rights: { type: "string" },
      title: { type: "string" },
      author: { type: "string" },
      cap: { type: "string" },
      job: { type: "string" },
      more: { type: "string" },
      retry: { type: "boolean" },
    },
  });
  const db = createDb();
  try {
    let jobId = values.job;
    if (jobId) {
      if (values.retry) await tryAgain(db, jobId);
      if (values.more !== undefined) {
        const job = await db.selectFrom("build_job").select(["cap_usd", "status"]).where("id", "=", jobId).executeTakeFirstOrThrow();
        const from = Number(job.cap_usd);
        if (job.status !== "paused" && job.status !== "stopped") throw new Error(`--more needs a paused or stopped build; this one is ${job.status}`);
        await carryOn(db, jobId, { status: job.status, fromCapUsd: from, toCapUsd: from + Number(values.more) });
      }
    } else {
      if (!values.file) throw new Error("--file <path> or --job <id> is required");
      if (!isRightsAnswer(values.rights)) throw new Error("--rights takes wrote_it, permission or public_domain_us");
      const file = { name: basename(values.file), content: new Uint8Array(await readFile(values.file)) };
      const suggested = suggestFromUpload(file);
      if (!suggested.ok) throw new Error(suggested.message);
      const upload = await ingestUpload(db, { file, title: values.title ?? suggested.title, author: values.author ?? suggested.author, rights: values.rights });
      let workId: string;
      if (upload.ok) {
        workId = upload.work.id;
        console.log(`brought in "${upload.work.title}": ${upload.chapters.length} divisions, ${upload.words} words`);
      } else if (upload.reason === "already_in" && upload.workId) {
        workId = upload.workId;
        console.log(upload.message);
      } else {
        throw new Error(upload.message);
      }
      const estimate = await estimateForWork(db, workId);
      console.log(`estimate: about ${estimate.minutes} minutes and $${estimate.usd.toFixed(2)} (up to $${estimate.usdUpTo.toFixed(2)})`);
      const job = await startBuild(db, { workId, capUsd: values.cap ? Number(values.cap) : undefined, rights: values.rights });
      jobId = job.id;
      console.log(`job ${job.id}, cap $${job.capUsd.toFixed(2)}`);
    }
    await runJob(db, jobId, { log: (m) => console.log(m) });
    const view = await jobProgress(db, jobId);
    if (!view) throw new Error(`no job ${jobId}`);
    console.log(`${view.status}: ${view.minutesSoFar} min, $${view.spentUsd.toFixed(2)} of $${view.capUsd.toFixed(2)}; world ${view.worldId}`);
    for (const s of view.stages) console.log(`  ${s.stage}: ${s.state}${s.unread.length ? ` (unread: ${s.unread.join(", ")})` : ""}`);
    if (view.message) console.log(view.message);
    if (view.status !== "done") process.exitCode = 1;
  } finally {
    await db.destroy();
    await stopTelemetry();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
