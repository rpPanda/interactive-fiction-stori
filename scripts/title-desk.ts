// Puts titles of one world on or off its shelf through the title desk: "unlisted" takes a title off the shelf, "approved"
// approves it, "none" puts it back as the world has it. It makes the desk's own write (src/story/desk.ts setTitleStatus, a
// title.desk.set edit of the world's log), so every reader of the shelf honours it at once. It is for a house world with no
// signed-in author at hand. If any plan is not a free title of the named world nothing is changed; it prints counts only, and calls
// no model. It runs on the database DATABASE_URL names (the local one when unset), so for the cloud:
//   bash -c 'source scripts/cloud/env.sh && DATABASE_URL="$CLOUD_DATABASE_URL" npx tsx scripts/title-desk.ts --world <world slug> --status unlisted <plan id>...'
import { parseArgs } from "node:util";
import { z } from "zod";
import { createDb, type Db } from "@/src/db";
import { pooled, setTitleStatus } from "@/src/story/desk";
import { worldBySlug } from "@/src/story/titles";

const ACTOR = "builder:title-desk";
const STATUS = { unlisted: "unlisted", approved: "approved", none: null } as const;
const USAGE = "usage: --world <world slug> --status unlisted|approved|none <plan id>...";

/** Sets each title's desk decision in the world with this slug. Every plan must be a free title of that world, or nothing is written; a title already so counts as not changed. */
export async function setDesk(db: Db, worldSlug: string, planIds: string[], status: keyof typeof STATUS): Promise<{ changed: number; notChanged: number }> {
  const world = await worldBySlug(db, worldSlug);
  if (!world) throw new Error(`no ready world has the slug ${worldSlug}`);
  const foreign = (await Promise.all(planIds.map(async (id) => ((await pooled(db, world.id, id)) ? 0 : 1)))).reduce<number>((n, x) => n + x, 0);
  if (foreign) throw new Error(`${foreign} of the ${planIds.length} plan ids are not free titles of ${worldSlug}; nothing was changed`);
  const counts = { changed: 0, notChanged: 0 };
  for (const planId of planIds) {
    const result = await setTitleStatus(db, world.id, planId, STATUS[status], ACTOR);
    if (result.ok) counts.changed += 1;
    else counts.notChanged += 1;
  }
  return counts;
}

async function main() {
  const { values, positionals } = parseArgs({ options: { world: { type: "string" }, status: { type: "string" } }, allowPositionals: true });
  const args = z
    .object({ world: z.string().min(1), status: z.enum(["unlisted", "approved", "none"]), planIds: z.array(z.uuid()).min(1) })
    .safeParse({ world: values.world, status: values.status, planIds: positionals });
  if (!args.success) throw new Error(USAGE);
  const db = createDb();
  try {
    const { changed, notChanged } = await setDesk(db, args.data.world, args.data.planIds, args.data.status);
    console.log(`${args.data.status}: ${changed} changed, ${notChanged} not changed`);
  } finally {
    await db.destroy();
  }
}

if (process.argv[1]?.endsWith("title-desk.ts")) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
