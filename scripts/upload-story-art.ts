// Upload public story illustrations to PLATES. A dry run is the default; --confirm performs writes.
import { execFile } from "node:child_process";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { promisify } from "node:util";
import { STORY_ART_FILES, STORY_ART_VERSION } from "@/lib/story-art";
import { storyArtDir } from "@/src/plates/files";

const BUCKET = "ifstori-plates";
const run = promisify(execFile);

async function main() {
  const { values, positionals } = parseArgs({
    options: { confirm: { type: "boolean", default: false } },
    allowPositionals: true,
  });
  if (positionals.length) throw new Error("usage: npm run cloud:story-art [-- --confirm]");
  const dir = storyArtDir();
  const found = (await readdir(dir)).filter((name) => name.endsWith(".webp"));
  const expected = new Set<string>(STORY_ART_FILES);
  const missing = STORY_ART_FILES.filter((name) => !found.includes(name));
  const unexpected = found.filter((name) => !expected.has(name));
  if (missing.length || unexpected.length) {
    throw new Error(`story-art files differ from the app list; missing: ${missing.join(", ") || "none"}; unexpected: ${unexpected.join(", ") || "none"}`);
  }
  const names = [...STORY_ART_FILES];
  for (const name of names) {
    console.log(`${values.confirm ? "uploading" : "would upload"} story-art/${STORY_ART_VERSION}/${name}`);
    if (values.confirm) {
      await run("npx", [
        "wrangler", "r2", "object", "put", `${BUCKET}/story-art/${STORY_ART_VERSION}/${name}`,
        "--file", path.join(dir, name), "--content-type", "image/webp", "--remote",
      ]);
    }
  }
  console.log(values.confirm
    ? `${names.length} file(s) uploaded to ${BUCKET}`
    : `dry run: ${names.length} file(s) would be uploaded to ${BUCKET}; pass --confirm to write`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
