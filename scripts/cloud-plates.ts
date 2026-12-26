// Uploads the drawn place pictures and their rating records to the R2 bucket the Worker reads them from, under the
// same keys as on disk (<world id>/<place id>[.<style id>.<version>].webp and .json). Overwrites, so it can be run again. Needs wrangler logged in.
// npm run cloud:plates -- [--dry-run] [--keep <folder>]   (--dry-run lists what would be uploaded; PLATES_DIR names another directory;
// --keep first saves what the bucket holds under each key into a new folder, which PLATES_DIR can put back)
import { execFile } from "node:child_process";
import { mkdir, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { promisify } from "node:util";
import { isPlateId, parsePlateName, platesDir } from "@/src/plates/files";

const BUCKET = "ifstori-plates";
const TYPES: Record<string, string> = { ".webp": "image/webp", ".json": "application/json" };

const run = promisify(execFile);

/** Every picture and record under the directory, as bucket keys (a draw's temporary files are not among them). */
async function keysIn(dir: string): Promise<string[]> {
  const keys: string[] = [];
  for (const world of await readdir(dir, { withFileTypes: true })) {
    if (!world.isDirectory() || !isPlateId(world.name)) continue;
    for (const name of await readdir(path.join(dir, world.name))) {
      if (parsePlateName(name)) keys.push(`${world.name}/${name}`);
    }
  }
  return keys.sort();
}

/** Saves what the bucket holds under the key, if anything. Any other failure stops the upload, so nothing is overwritten unsaved. */
async function keep(key: string, folder: string): Promise<void> {
  const file = path.join(folder, key);
  await mkdir(path.dirname(file), { recursive: true });
  try {
    await run("npx", ["wrangler", "r2", "object", "get", `${BUCKET}/${key}`, "--file", file, "--remote"]);
  } catch (e) {
    const { stdout = "", stderr = "" } = e as { stdout?: string; stderr?: string };
    if (!`${stdout}${stderr}`.includes("The specified key does not exist")) throw e;
    // Wrangler leaves an empty file for a key it does not find, which must not be put back as a picture.
    await rm(file, { force: true });
  }
}

async function main() {
  const { values } = parseArgs({ options: { "dry-run": { type: "boolean", default: false }, keep: { type: "string" } } });
  const dir = platesDir();
  const keys = await keysIn(dir);
  if (values.keep && !values["dry-run"]) {
    await mkdir(values.keep);
    for (const key of keys) await keep(key, values.keep);
  }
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
