// Plays a story in the terminal, with real prose: start, read as it is written, choose, to the end.
// Makes model calls (about $0.25 a story). Uses the fixture plan unless --plan names a JSON file from plan-story.
// npm run play -- [--plan file.json] [--world "<world name>"] [--choose action,action] [--stop-at <chapter>]
import { lockToLocalDatabase } from "@/src/db/local-only";
import { readFile } from "node:fs/promises";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import { keepWriting, makeChoice, startStory } from "@/src/story/play";
import { storyView } from "@/src/story/view";
import { startTelemetry } from "@/src/telemetry";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const { values } = parseArgs({
    options: {
      plan: { type: "string" },
      world: { type: "string", default: "The Adventures of Sherlock Holmes" },
      choose: { type: "string" },
      "stop-at": { type: "string" },
    },
  });
  const stopTelemetry = startTelemetry("edition-of-one-play");
  const db = createDb();
  const ask = values.choose ? null : createInterface({ input: process.stdin, output: process.stdout });
  const scripted = values.choose?.split(",") ?? [];
  try {
    const world = await db.selectFrom("world").select("id").where("name", "=", values.world).where("archived_at", "is", null).executeTakeFirst();
    if (!world) throw new Error(`No world named "${values.world}"`);
    const { plan, settings } = values.plan ? JSON.parse(await readFile(values.plan, "utf8")) : { plan: PLAN, settings: SETTINGS };
    const started = Date.now();
    const storyId = await startStory(db, world.id, plan, settings);
    console.log(`story ${storyId}\n`);
    const stopAt = values["stop-at"] ? Number(values["stop-at"]) : undefined;
    let writing = keepWriting(db, storyId, { stopAt });
    let shown = 0;
    let chapter = 0;
    for (;;) {
      const view = (await storyView(db, storyId))!;
      if (view.failed) throw new Error("a chapter could not be written");
      const current = view.chapters.at(-1)!;
      if (current.number !== chapter) {
        chapter = current.number;
        shown = 0;
        console.log(`\n=== ${chapter}. ${current.title}  (${((Date.now() - started) / 1000).toFixed(0)} s)\n`);
      }
      for (const p of current.paragraphs.slice(shown)) console.log(`${p.text}\n`);
      shown = current.paragraphs.length;
      if (view.ending) {
        console.log(`\n--- ${view.ending.tone}: ${view.ending.line}\n`);
        for (const p of view.ending.epilogue) console.log(`${p.text}\n`);
        break;
      }
      if (stopAt !== undefined && current.number >= stopAt && current.complete) {
        console.log(`\n--- stopped after chapter ${current.number}`);
        break;
      }
      if (current.complete && current.choices.length) {
        current.choices.forEach((c, i) => console.log(`  ${i + 1}. ${c.label}`));
        const pick = scripted.length
          ? current.choices.find((c) => c.id === scripted[0]) ?? current.choices[0]
          : current.choices[Number(await ask!.question("> ")) - 1] ?? current.choices[0];
        scripted.shift();
        console.log(`  chose: ${pick.label}`);
        await writing;
        await makeChoice(db, storyId, pick.id);
        writing = keepWriting(db, storyId, { stopAt });
        continue;
      }
      await sleep(2_000);
    }
    await writing;
    const cost = await db
      .selectFrom("model_call")
      .select((eb) => [eb.fn.sum<string>("cost_usd").as("usd"), eb.fn.countAll<string>().as("calls")])
      .where("unit", "like", `story/${storyId}/%`)
      .executeTakeFirst();
    console.log(`\n${cost?.calls} calls, $${Number(cost?.usd ?? 0).toFixed(3)}, ${((Date.now() - started) / 1000).toFixed(0)} s`);
  } finally {
    ask?.close();
    await db.destroy();
    await stopTelemetry();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
