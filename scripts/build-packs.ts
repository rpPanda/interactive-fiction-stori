// Checks every pack in packs/ and writes src/packs/generated.ts, which Workers read because they have no filesystem.
// npm run packs            writes the file
// npm run packs -- --check fails when the committed file is not current
import { readFile, writeFile } from "node:fs/promises";
import { GENERATED_FILE, readPacks, renderGenerated } from "@/src/packs/build";

async function main() {
  const packs = await readPacks();
  const text = renderGenerated(packs);
  if (process.argv.includes("--check")) {
    const current = await readFile(GENERATED_FILE, "utf8").catch(() => "");
    if (current !== text) throw new Error("src/packs/generated.ts is not current: run npm run packs");
  } else {
    await writeFile(GENERATED_FILE, text);
  }
  console.log(`${packs.length} packs: ${packs.map((p) => `${p.kind}/${p.id}@${p.version}`).join(", ")}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
