// Uploads the drawn place pictures and their rating records to the R2 bucket the Worker reads them from, under the
// same keys as on disk (<world id>/<place id>.webp and .json). Overwrites, so it can be run again. Needs wrangler logged in.
// npm run cloud:plates -- [--dry-run]   (lists what would be uploaded; PLATES_DIR names another directory)
import { execFile } from "node:child_process";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { promisify } from "node:util";
import { isPlateId, platesDir } from "@/src/plates/files";

const BUCKET = "ifstori-plates";
const TYPES: Record<string, string> = { ".webp": "image/webp", ".json": "application/json" };

const run = promisify(execFile);

/** Every picture and record under the directory, as bucket keys (a draw's temporary files are not among them). */
async function keysIn(dir: string): Promise<string[]> {
  const keys: string[] = [];
  for (const world of await readdir(dir, { withFileTypes: true })) {
    if (!world.isDirectory() || !isPlateId(world.name)) continue;
    for (const name of await readdir(path.join(dir, world.name))) {
      const { name: place, ext } = path.parse(name);
      if (ext in TYPES && isPlateId(place)) keys.push(`${world.name}/${name}`);
    }
  }
  return keys.sort();
}

async function main() {
  const { values } = parseArgs({ options: { "dry-run": { type: "boolean", default: false } } });
  const dir = platesDir();
  const keys = await keysIn(dir);
  for (const key of keys) {
    console.log(`${values["dry-run"] ? "would upload" : "uploading"} ${key}`);
    if (values["dry-run"]) continue;
    await run("npx", ["wrangler", "r2", "object", "put", `${BUCKET}/${key}`, "--file", path.join(dir, key), "--content-type", TYPES[path.extname(key)], "--remote"]);
  }
  console.log(values["dry-run"] ? `dry run: ${keys.length} file(s) would be uploaded to ${BUCKET}` : `${keys.length} file(s) uploaded to ${BUCKET}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
