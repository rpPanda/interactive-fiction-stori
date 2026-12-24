// Restates the protagonist's age in the lead description of two live romance titles that state none, so a reader can begin them: the
// edition form sends no age, and a begin refuses a lead whose age is not stated as an adult's (startFromTitle). Each row is named by
// id and must still hold the text given here; only that one field of the plan changes. The dry run (the default) reads, prints each
// row's text before and after, lists every live title that fails the title gate, and writes nothing. --apply writes the rollback record
// first (--record names a new file) and then changes both rows in one transaction. --rollback <record> puts the old text back where the
// new text is still there. --apply and --rollback need --confirm-host with the host:port/database they act on, and a rollback record only
// works on that database and only with this script's own changes.
//   bash -c 'source scripts/cloud/env.sh && DATABASE_URL="$CLOUD_DATABASE_URL" npx tsx scripts/restate-shelf-leads.ts'
//   bash -c 'source scripts/cloud/env.sh && DATABASE_URL="$CLOUD_DATABASE_URL" npx tsx scripts/restate-shelf-leads.ts --apply --confirm-host <host:port/database> --record <new file>'
import { writeFileSync, readFileSync } from "node:fs";
import { sql } from "kysely";
import pg from "pg";
import { createDb, DEFAULT_DATABASE_URL, type Db } from "@/src/db";
import { withLeadAbout, titleLeadProblem } from "@/src/story/casting";
import { StoryPlan } from "@/src/story/plan";
import { titled } from "@/src/story/pool";

const CHANGES = [
  {
    planId: "110df4d5-c754-42f9-90c8-154b4bfa6aed",
    title: "The Saturday Train",
    before: "A visitor to Baker Street, attentive to the people they meet and open to an unexpected attachment.",
    after: "A visitor to Baker Street, aged twenty-five, attentive to the people they meet and open to an unexpected attachment.",
  },
  {
    planId: "bed52071-e4ec-4ff9-8b4c-fca9ca6cd5c0",
    title: "The Hours Between",
    before: "A paid hospital clerk, observant and conscientious, who wants to be of use.",
    after: "A paid hospital clerk, aged twenty-five, observant and conscientious, who wants to be of use.",
  },
];

type Change = { planId: string; title: string; before: string; after: string };

const USAGE = "restate-shelf-leads takes --apply --record <new file> or --rollback <record>, each with --confirm-host <host:port/database>";

/** Where the driver would connect, read without connecting: host:port/database, which --confirm-host must name exactly. */
function endpointOf(url: string): string {
  const client = new pg.Client({ connectionString: url });
  return `${client.host}:${client.port}/${client.database}`;
}

function argValue(args: string[], name: string): string | undefined {
  const at = args.indexOf(name);
  return at === -1 ? undefined : args[at + 1];
}

/** Sets the lead's description where the row still holds `from`; the number of rows changed (0 or 1). */
async function rewrite(db: Db, planId: string, from: string, to: string): Promise<number> {
  const result = await sql`update story_plan_pool set plan = jsonb_set(plan, '{telling,viewpoints,0,about}', to_jsonb(${to}::text)) where id = ${planId}::uuid and plan #>> '{telling,viewpoints,0,about}' = ${from} and taken_at is null and reader_world_id is null`.execute(db);
  return Number(result.numAffectedRows ?? 0);
}

/** Each live title (on the shelf: not taken, not a reader's own copy) that fails the title gate, with why. */
async function failingTitles(db: Db): Promise<string[]> {
  const rows = await db.selectFrom("story_plan_pool").select(["id", "plan"]).where("taken_at", "is", null).where("reader_world_id", "is", null).where(titled).execute();
  return rows.flatMap((row) => {
    const parsed = StoryPlan.safeParse(row.plan);
    if (!parsed.success) return [`${row.id}: does not read as a story plan`];
    const problem = titleLeadProblem(parsed.data);
    return problem ? [`${row.id} ${parsed.data.title}: ${problem}`] : [];
  });
}

async function dryRun(db: Db): Promise<void> {
  await db.transaction().execute(async (trx) => {
    await sql`set transaction read only`.execute(trx);
    for (const change of CHANGES) {
      const row = await trx.selectFrom("story_plan_pool").select(["plan"]).where("id", "=", change.planId).where("taken_at", "is", null).where("reader_world_id", "is", null).where(titled).executeTakeFirst();
      const stored = row ? StoryPlan.safeParse(row.plan) : null;
      if (!stored?.success) {
        console.log(`${change.title}: not a live title; nothing to change`);
        continue;
      }
      if (stored.data.telling?.viewpoints[0]?.about !== change.before) {
        console.log(`${change.title}: its lead text is not the expected one; nothing to change`);
        continue;
      }
      const updated = withLeadAbout(stored.data, change.after);
      const valid = StoryPlan.safeParse(updated).success && titleLeadProblem(updated) === null;
      console.log(`${change.title} (${change.planId}): would change, valid after change: ${valid}`);
      console.log(`  before: ${change.before}`);
      console.log(`  after:  ${change.after}`);
    }
  });
  const failing = await failingTitles(db);
  console.log(failing.length ? `live titles failing the title gate:\n  ${failing.join("\n  ")}` : "live titles failing the title gate: none");
}

async function apply(db: Db, recordPath: string, target: string): Promise<void> {
  writeFileSync(recordPath, JSON.stringify({ recordedAt: new Date().toISOString(), target, changes: CHANGES }, null, 2) + "\n", { flag: "wx" });
  await db.transaction().execute(async (trx) => {
    for (const change of CHANGES) {
      if ((await rewrite(trx, change.planId, change.before, change.after)) !== 1) throw new Error(`${change.title}: its lead text is not the expected one; nothing was changed`);
      const row = await trx.selectFrom("story_plan_pool").select(["plan"]).where("id", "=", change.planId).executeTakeFirstOrThrow();
      const stored = StoryPlan.safeParse(row.plan);
      if (!stored.success || titleLeadProblem(stored.data)) throw new Error(`${change.title}: the changed title would still fail the title gate; nothing was changed`);
    }
  });
  console.log(`changed ${CHANGES.length} titles; rollback record: ${recordPath}`);
}

async function rollback(db: Db, recordPath: string, target: string): Promise<void> {
  const record = JSON.parse(readFileSync(recordPath, "utf8")) as { target?: string; changes?: Change[] };
  const shape = (changes: Change[]) => JSON.stringify(changes.map(({ planId, title, before, after }) => [planId, title, before, after]));
  if (record.target !== target) throw new Error("the rollback record was made for another database; nothing was rolled back");
  if (shape(record.changes ?? []) !== shape(CHANGES)) throw new Error("the rollback record does not match this script's changes; nothing was rolled back");
  await db.transaction().execute(async (trx) => {
    for (const change of CHANGES) {
      if ((await rewrite(trx, change.planId, change.after, change.before)) !== 1) throw new Error(`${change.title}: its lead text is not the changed one; nothing was rolled back`);
    }
  });
  console.log(`rolled back ${CHANGES.length} titles from ${recordPath}`);
}

async function main() {
  const args = process.argv.slice(2);
  const url = process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL;
  const target = endpointOf(url);
  console.error(`restate-shelf-leads target ${target}`);
  const applying = args.includes("--apply");
  const recordPath = argValue(args, "--record");
  const rollbackPath = argValue(args, "--rollback");
  if (applying && rollbackPath !== undefined) throw new Error(USAGE);
  if (applying && recordPath === undefined) throw new Error(USAGE);
  if ((applying || rollbackPath !== undefined) && argValue(args, "--confirm-host") !== target) throw new Error(`rerun with --confirm-host ${target}`);
  const db = createDb(url);
  try {
    if (rollbackPath !== undefined) await rollback(db, rollbackPath, target);
    else if (applying) await apply(db, recordPath!, target);
    else await dryRun(db);
  } finally {
    await db.destroy();
  }
}

if (process.argv[1]?.endsWith("restate-shelf-leads.ts")) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
