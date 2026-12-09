import { createDb } from "@/src/db";
import { planAhead } from "@/src/story/pool";
import { recentPlans } from "@/src/story/recent";
import { startTelemetry } from "@/src/telemetry";
async function main() {
  const stop = startTelemetry("fixes-plan3");
  const db = createDb();
  const jobs: [string, number][] = [["The Adventures of Sherlock Holmes", 3], ["Pride and Prejudice", 2]];
  for (const [name, n] of jobs) {
    const w = await db.selectFrom("world").select("id").where("name", "=", name).executeTakeFirstOrThrow();
    for (let i = 0; i < n; i++) {
      const ok = await planAhead(db, w.id);
      const r = await recentPlans(db, w.id, 1);
      console.log(name, i, ok, JSON.stringify(r[0]));
    }
  }
  await db.destroy();
  await stop();
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
