import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const bundleServer = fileURLToPath(
  new URL("../node_modules/@opennextjs/cloudflare/dist/cli/build/bundle-server.js", import.meta.url),
);
const source = await readFile(bundleServer, "utf8");
const anchor = "        minifyIdentifiers: false,\n";
const syntaxOption = "        minifySyntax: projectOpts.minify && !debug,\n";
const anchors = source.split(anchor).length - 1;

if (anchors !== 1) {
  throw new Error(`Expected one OpenNext minifyIdentifiers option in ${bundleServer}; found ${anchors}.`);
}

const afterAnchor = source.slice(source.indexOf(anchor) + anchor.length);
const keepNamesOption = "        keepNames: true,\n";

if (afterAnchor.startsWith(`${keepNamesOption}${syntaxOption}`)) {
  console.log("OpenNext server bundle already preserves function names.");
} else {
  if (!afterAnchor.startsWith(syntaxOption)) {
    throw new Error(`OpenNext server bundle options changed in ${bundleServer}; refusing to patch.`);
  }

  const insertion = source.indexOf(anchor) + anchor.length;
  await writeFile(bundleServer, `${source.slice(0, insertion)}${keepNamesOption}${source.slice(insertion)}`);
  console.log("Enabled esbuild keepNames for the OpenNext server bundle.");
}
