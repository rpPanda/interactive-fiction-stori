// Builds the landing mockups: node docs/landing/build.mjs
// Each src/<name>.html becomes options/<name>.html with the shared CSS inlined.
// Fonts are referenced by relative path from docs/journeys/reader/src/assets (committed).
// Cover pictures are the gitignored world plates (.data/plates), referenced by absolute file path and never copied.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const plates = path.join(process.env.PLATES_DIR ?? "/Users/ruddhipanda/explore/interactive-fiction/.data/plates");

const PLATE = {
  H1: "5350d4ee-c3fe-4d0b-bc58-1a95eecbb789/300c7ad3-b731-54e8-8cc0-bea6c0089636", // Holmes: street, church spire
  H2: "5350d4ee-c3fe-4d0b-bc58-1a95eecbb789/39bbfed3-ef44-5d92-bde5-6703b5b1ca0d", // Holmes: the river and Westminster
  H3: "5350d4ee-c3fe-4d0b-bc58-1a95eecbb789/8eabee22-7a5a-5ad8-a5cd-d66a75a249b1", // Holmes: a City street under St Paul's
  A1: "902907b5-edd4-463d-b188-05a1c6cf2e9c/8c5f4b81-fc88-563e-a0ba-eaf1cc1d564f", // Austen: a country house, cut paper
  A2: "902907b5-edd4-463d-b188-05a1c6cf2e9c/8fe4c757-1527-52ef-bcb2-918f4747f1b3", // Austen: Meryton, cut paper
  S1: "fe1af7a7-9033-4641-a6ac-c307a48085cb/44d3ea24-a126-5944-b112-dc835a8ec3be", // Styles: the house in sepia
};
const MARK = readFileSync(path.join(root, "brand/mark.svg"), "utf8")
  .replace(/<title.*?<\/title>/, "").replace(' role="img" aria-labelledby="t"', ' class="mk" aria-hidden="true" focusable="false"').replace('fill="#111111"', 'fill="currentColor"');

const base = readFileSync(path.join(here, "src/base.css"), "utf8");
const out = path.join(here, "options");
for (const f of readdirSync(path.join(here, "src")).filter((n) => n.endsWith(".html"))) {
  let html = readFileSync(path.join(here, "src", f), "utf8")
    .replace("{{BASE}}", () => base)
    .replaceAll("{{MARK}}", () => MARK)
    .replace(/\{\{LOGO:([\w.-]+)\}\}/g, (_, n) => `../logo/${n}`)
    .replace(/\{\{P:(\w+)\}\}/g, (_, k) => `file://${plates}/${PLATE[k]}.webp`)
    .replace(/\{\{FONT:([\w.-]+)\}\}/g, (_, n) => `../../journeys/reader/src/assets/${n}`);
  writeFileSync(path.join(out, f), html);
  console.log("built", f);
}
