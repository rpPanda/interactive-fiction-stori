// Checks every pack in packs/ and writes src/packs/generated.ts, which Workers read because they have no filesystem, and
// src/packs/genres.generated.ts, the genres' names and bands the pages read, and the genre bands in app/globals.css.
// npm run packs            writes the files
// npm run packs -- --check fails when a committed file is not current
import { readFile, writeFile } from "node:fs/promises";
import { GENERATED_FILE, GENRES_FILE, GLOBALS_FILE, readPacks, renderGenerated, renderGenres, renderGlobals } from "@/src/packs/build";

async function main() {
  const packs = await readPacks();
  const files = [
    [GENERATED_FILE, renderGenerated(packs)],
    [GENRES_FILE, renderGenres(packs)],
    [GLOBALS_FILE, renderGlobals(await readFile(GLOBALS_FILE, "utf8"), packs)],
  ] as const;
  for (const [file, text] of files) {
    if (process.argv.includes("--check")) {
      const current = await readFile(file, "utf8").catch(() => "");
      if (current !== text) throw new Error(`${file.slice(process.cwd().length + 1)} is not current: run npm run packs`);
    } else {
      await writeFile(file, text);
    }
  }
  console.log(`${packs.length} packs: ${packs.map((p) => `${p.kind}/${p.id}@${p.version}`).join(", ")}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
