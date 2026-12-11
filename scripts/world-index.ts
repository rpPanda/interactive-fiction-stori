// Builds the semantic index of one book (src/world/passage-index.ts): its paragraphs are sent to OpenAI under the site's key, a
// request at a time, within the site's $5 index ceiling and its monthly cap. It refuses to run without SPEND_SITE (so spend is
// attributed to a site) or STORY_MONTHLY_USD (so the monthly cap can be enforced). Allow the book on the world's Sources page
// first. A failed request stops the book; an operator runs again with --retry-failed to send one request. Resumable: run it
// again to carry on, and it stops after --max-requests requests whatever the money.
// Usage: npm run world:index -- <book id> [--max-requests 1..200] [--retry-failed]
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { lockToLocalDatabase } from "@/src/db/local-only";
import { indexWork, WORLD_INDEX_CAP_USD } from "@/src/world/passage-index";

const USAGE = [
  "Usage: npm run world:index -- <book id> [--max-requests 1..200] [--retry-failed]",
  "  --max-requests  requests this run may send (default 20)",
  "  --retry-failed  clear a book's stop so one request may be sent; a further failure stops it again",
  "  -h, --help      show this and exit",
  "Needs SPEND_SITE and STORY_MONTHLY_USD set.",
].join("\n");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function main() {
  lockToLocalDatabase();
  let parsed;
  try {
    parsed = parseArgs({
      args: process.argv.slice(2),
      allowPositionals: true,
      strict: true,
      options: { "max-requests": { type: "string", default: "20" }, "retry-failed": { type: "boolean", default: false }, help: { type: "boolean", short: "h", default: false } },
    });
  } catch (e) {
    console.error(`${e instanceof Error ? e.message : String(e)}\n${USAGE}`);
    return 2;
  }
  const { values, positionals } = parsed;
  if (values.help) {
    console.log(USAGE);
    return 0;
  }
  const [workId] = positionals;
  const maxRequests = Number(values["max-requests"]);
  if (positionals.length !== 1 || !UUID.test(workId) || !Number.isInteger(maxRequests) || maxRequests < 1 || maxRequests > 200) {
    console.error(USAGE);
    return 2;
  }
  if (!process.env.SPEND_SITE) {
    console.error("SPEND_SITE is not set, so the spend cannot be attributed to a site. Nothing was sent.");
    return 1;
  }
  const db = createDb();
  try {
    const run = await indexWork(db, workId, { maxRequests, retryFailed: values["retry-failed"] });
    console.log(JSON.stringify({ ...run, capUsd: WORLD_INDEX_CAP_USD }));
    return run.status === "done" || run.status === "paused" ? 0 : 1;
  } finally {
    await db.destroy();
  }
}

main().then((code) => {
  process.exitCode = code;
});
