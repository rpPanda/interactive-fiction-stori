// Gives the listed titles of a database what the front page is made of, where they have none: each title's opening lines
// (src/story/you.ts), each world's stamped binding (src/looks/binding.ts), and a picture of each title's opening. Made for the live
// shelf, whose titles were written before any of these were. Run it after the code that reads them is deployed.
// The dry run (the default) reads, lists what is missing and what it should cost, and writes nothing. --apply is PAID, writes the lines
// and bindings, and draws the pictures into --pictures (cloud:plates uploads them); what it wrote is kept in the --record file as it goes.
// It can be run again, with a new record, to finish what a stopped run left. --rollback <record> takes back the lines and bindings
// that are still as it wrote them. --apply and --rollback need --confirm-host with the host:port/database they act on.
//   npx tsx scripts/dress-shelf.ts [--pictures <folder>]
//   npx tsx scripts/dress-shelf.ts --apply --confirm-host <host:port/database> --record <new file> [--pictures <folder>]
//   npx tsx scripts/dress-shelf.ts --rollback <record> --confirm-host <host:port/database>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { sql } from "kysely";
import { createDb, DEFAULT_DATABASE_URL, type Db } from "@/src/db";
import { confirmsDatabaseTarget, databaseTarget } from "@/src/db/target";
import { RunBudget, withBudget } from "@/src/llm/budget";
import { limitFromEnv, siteSpend } from "@/src/llm/spend";
import { draftBindings } from "@/src/looks/binding";
import { loggedKit, loggedKitAt } from "@/src/looks/current";
import { briefOf, DRAFT_BUDGET_USD, worldBrief } from "@/src/looks/draft";
import { drawPlatesForTitle } from "@/src/plates/draw";
import type { You } from "@/src/story/plan";
import { listedTitles, readyWorldsWithTitles } from "@/src/story/titles";
import { writeYou } from "@/src/story/you";
import { applyEdits, undoBody } from "@/src/world/edits";

const ACTOR = "builder:bind";
/** The most a run may spend on lines and bindings. Pictures are held to their own cap (PLATE_CAP_USD). */
const WORDS_CAP_USD = 2;
/** What each cost on the local shelf, for the estimate. */
const USUAL_USD = { lines: 0.005, binding: 0.04, picture: 0.016 };

type Change = { lines: string; you: You } | { binding: string; seq: number };

async function missing(db: Db, pictures: string) {
  const titles = await listedTitles(db);
  const worlds = [];
  for (const world of await readyWorldsWithTitles(db, titles)) {
    // The kit exactly as the log holds it: the reading page's own read gives up on a slow database and wears plain paper, which must not be written back.
    const kit = await loggedKitAt(db, world.id, null);
    if (!kit) console.log(`${world.name}: has no readable look; left as it is`);
    else if (!kit.cover) worlds.push({ world, kit });
  }
  const undrawn = [];
  for (const title of titles) {
    const report = await drawPlatesForTitle(db, title.slug, { dir: pictures, dryRun: true });
    if (report.wouldDraw.length) undrawn.push(title);
    for (const u of report.unmatched) console.log(`${title.title}: no place answers to "${u.line}"; no picture`);
  }
  return { lines: titles.filter((t) => !t.you), worlds, undrawn };
}

async function dryRun(db: Db, pictures: string): Promise<void> {
  const { lines, worlds, undrawn } = await missing(db, pictures);
  console.log(`no opening lines (${lines.length}): ${lines.map((t) => t.title).join("; ")}`);
  console.log(`no binding (${worlds.length}): ${worlds.map((w) => w.world.name).join("; ")}`);
  console.log(`no picture in ${pictures} (${undrawn.length}): ${undrawn.map((t) => t.title).join("; ")}`);
  const usd = lines.length * USUAL_USD.lines + worlds.length * USUAL_USD.binding + undrawn.length * USUAL_USD.picture;
  console.log(`dry run: nothing written, nothing spent; usually about $${usd.toFixed(2)}`);
}

async function apply(db: Db, pictures: string, recordPath: string, target: string): Promise<void> {
  const month = limitFromEnv("STORY_MONTHLY_USD");
  if (!process.env.SPEND_SITE?.trim() || !month) throw new Error("SPEND_SITE and STORY_MONTHLY_USD must be set, as the site has them; nothing was sent");
  if ((await siteSpend(db, "month")) + WORDS_CAP_USD > month) throw new Error("the site's month has too little left for this; nothing was sent");
  const { lines, worlds } = await missing(db, pictures);
  writeFileSync(recordPath, `${JSON.stringify({ target })}\n`, { flag: "wx" });
  const record = (change: Change) => appendFileSync(recordPath, `${JSON.stringify(change)}\n`);
  const budget = new RunBudget(WORDS_CAP_USD);
  let left = 0;

  for (const title of lines) {
    const you = await withBudget(budget, () => writeYou(db, title.planId));
    if (you) record({ lines: title.planId, you });
    else left++;
    console.log(you ? `${title.title}: ${you.who} ${you.where}. ${you.now} [${you.act}]` : `${title.title}: no lines written`);
  }
  for (const { world, kit } of worlds) {
    const about = { ...(await worldBrief(db, world.id, world.name)), steer: null, brief: await briefOf(db, world.id) };
    const drawn = await withBudget(new RunBudget(DRAFT_BUDGET_USD, budget), () => draftBindings({ db, stage: "look.draft", tier: "strong" }, { world: about, looks: [kit] }, { log: console.log }));
    if (!drawn) {
      left++;
      continue;
    }
    const cover = drawn[0];
    const { applied, rejected } = await applyEdits(db, world.id, [{ kind: "kit.set", kit: { ...kit, cover }, source: "bound by scripts/dress-shelf.ts" }], ACTOR, null, (state) =>
      isDeepStrictEqual(loggedKit(state.look.look?.look), kit) ? null : `${world.name}: its look was changed while the binding was drawn; run this again`,
    );
    if (applied[0]) record({ binding: world.id, seq: applied[0].seq });
    else left++;
    console.log(rejected[0] ? `${world.name}: ${rejected[0].reason}` : `${world.name}: ${cover.stamps?.emblem.of} and ${cover.stamps?.companion.of}`);
  }
  // Last, since a picture shows the thing its title's lines name.
  for (const title of await listedTitles(db)) {
    const { drawn, failed, stoppedBy } = await drawPlatesForTitle(db, title.slug, { dir: pictures });
    for (const d of drawn) console.log(`${title.title}: drew ${d.placeName}`);
    for (const f of failed) console.log(`${title.title}: picture failed: ${f.error}`);
    left += failed.length;
    if (stoppedBy === "cap") throw new Error("the picture cap is reached; what was made is kept, and the rest are not drawn");
  }
  console.log(`done, ${left} left undone; record: ${recordPath}; pictures: ${pictures}`);
}

async function rollback(db: Db, recordPath: string, target: string): Promise<void> {
  const [head, ...changes] = readFileSync(recordPath, "utf8").trim().split("\n").map((line) => JSON.parse(line)) as [{ target: string }, ...Change[]];
  if (head.target !== target) throw new Error("the record was made for another database; nothing was rolled back");
  for (const change of changes) {
    if ("lines" in change) {
      const done = await sql`update story_plan_pool set plan = plan - 'you' where id = ${change.lines}::uuid and plan->'you' = ${JSON.stringify(change.you)}::jsonb`.execute(db);
      console.log(`lines ${change.lines}: ${Number(done.numAffectedRows) ? "taken back" : "changed since; left as they are"}`);
    } else {
      try {
        const { rejected } = await applyEdits(db, change.binding, [await undoBody(db, change.binding, change.seq)], ACTOR);
        console.log(`binding ${change.binding}: ${rejected[0]?.reason ?? "taken back"}`);
      } catch (error) {
        console.log(`binding ${change.binding}: ${error instanceof Error ? error.message : error}`);
      }
    }
  }
}

async function main() {
  const { values } = parseArgs({ options: { apply: { type: "boolean", default: false }, rollback: { type: "string" }, record: { type: "string" }, pictures: { type: "string", default: path.join(".data", "live-plates") }, "confirm-host": { type: "string" } } });
  const url = process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL;
  const target = databaseTarget(url);
  console.error(`dress-shelf target ${target}`);
  if (values.apply && values.rollback !== undefined) throw new Error("--apply and --rollback are two different runs");
  if (values.apply && !values.record) throw new Error("--apply needs --record <new file>");
  if ((values.apply || values.rollback !== undefined) && !confirmsDatabaseTarget(url, values["confirm-host"])) throw new Error(`rerun with --confirm-host ${target}`);
  const db = createDb(url);
  try {
    if (values.rollback !== undefined) await rollback(db, values.rollback, target);
    else if (values.apply) await apply(db, path.resolve(values.pictures), values.record!, target);
    else await dryRun(db, path.resolve(values.pictures));
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
