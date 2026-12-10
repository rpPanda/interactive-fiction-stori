// Usage: npm run ingest -- <file> [--slug <slug>] [--rights public_domain_us|uploader_confirmed]
import { lockToLocalDatabase } from "@/src/db/local-only";
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { ingestBook } from "@/src/corpus/store";

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { slug: { type: "string" }, rights: { type: "string", default: "public_domain_us" } },
  });
  if (positionals.length !== 1) throw new Error("usage: ingest <file> [--slug s] [--rights r]");
  if (values.rights !== "public_domain_us" && values.rights !== "uploader_confirmed") throw new Error("bad --rights");
  const db = createDb();
  try {
    const outcome = await ingestBook(db, {
      raw: await readFile(positionals[0], "utf8"),
      slug: values.slug,
      rightsBasis: values.rights,
    });
    if (outcome.status === "unchanged") {
      console.log(`unchanged: ${outcome.slug}`);
      return;
    }
    const r = outcome.report;
    console.log(`created: ${outcome.slug}`);
    console.log(`  divisions by level: ${JSON.stringify(r.divisionsByLevel)}`);
    console.log(`  paragraphs: ${r.paragraphs} (${r.paragraphWords} words, ${(r.keptShare * 100).toFixed(1)}% of the text)`);
    console.log(`  front matter cut: ${r.frontMatter.blocks} blocks, ${r.frontMatter.words} words`);
    console.log(`  back matter cut: ${r.backMatter.blocks} blocks, ${r.backMatter.words} words`);
    console.log(`  captions: ${r.captions}; contents entries dropped: ${r.contentsEntriesDropped}`);
    console.log(`  short divisions: ${r.shortDivisions.join(", ") || "none"}; flagged blocks: ${r.flaggedBlocks.length}`);
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
