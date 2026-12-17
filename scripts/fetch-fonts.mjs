// Downloads the curated font list into public/fonts and writes lib/font-faces.css
// and lib/font-catalog.json. Run once when the list changes: node scripts/fetch-fonts.mjs
// Latin subset only. Each listed family was verified against Google Fonts' upstream OFL-1.1 metadata.

import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";

const BODY = [400, "400i", 700];

// [family, category, roles, styles]. "body" faces can also set headings.
const LIST = [
  ["Literata", "serif", ["body", "heading"], BODY],
  ["EB Garamond", "serif", ["body", "heading"], BODY],
  ["Source Serif 4", "serif", ["body", "heading"], BODY],
  ["Libre Caslon Text", "serif", ["body", "heading"], BODY],
  ["Spectral", "serif", ["body", "heading"], BODY],
  ["Vollkorn", "serif", ["body", "heading"], BODY],
  ["Alegreya", "serif", ["body", "heading"], BODY],
  ["Cardo", "serif", ["body", "heading"], BODY],
  ["Gentium Book Plus", "serif", ["body", "heading"], BODY],
  ["Merriweather", "serif", ["body", "heading"], BODY],
  ["PT Serif", "serif", ["body", "heading"], BODY],
  ["Libre Baskerville", "serif", ["body", "heading"], BODY],
  ["Old Standard TT", "serif", ["body", "heading"], BODY],
  ["Charis SIL", "serif", ["body", "heading"], BODY],
  ["Bitter", "slab", ["body", "heading"], BODY],
  ["Libre Franklin", "sans", ["body", "heading"], [...BODY, 800]],
  ["Public Sans", "sans", ["body", "heading"], BODY],
  ["Atkinson Hyperlegible", "sans", ["body", "heading"], BODY],
  ["Source Sans 3", "sans", ["body", "heading"], BODY],
  ["Work Sans", "sans", ["body", "heading"], BODY],
  ["Karla", "sans", ["body", "heading"], BODY],
  ["Archivo", "sans", ["body", "heading"], [...BODY, 800]],
  ["Zilla Slab", "slab", ["heading"], [600, 700]],
  ["Gilda Display", "didone", ["heading"], [400]],
  ["Bodoni Moda", "didone", ["heading"], [400, "400i", 600, 700]],
  ["Abril Fatface", "didone", ["heading"], [400]],
  ["Alfa Slab One", "slab", ["heading"], [400]],
  ["Rozha One", "didone", ["heading"], [400]],
  ["Cinzel", "inscriptional", ["heading"], [400, 700]],
  ["IM Fell English", "old-style", ["heading"], [400, "400i"]],
  ["Sorts Mill Goudy", "old-style", ["heading"], [400, "400i"]],
  ["UnifrakturMaguntia", "blackletter", ["heading"], [400]],
  ["Uncial Antiqua", "uncial", ["heading"], [400]],
  ["Oswald", "condensed", ["heading"], [500, 700]],
  ["Rye", "western", ["heading"], [400]],
  ["Poiret One", "deco", ["heading"], [400]],
  ["Limelight", "deco", ["heading"], [400]],
  ["Josefin Sans", "deco", ["heading"], [600, 700]],
  ["Eczar", "serif", ["heading"], [600, 700]],
  ["Yeseva One", "didone", ["heading"], [400]],
  ["Marcellus", "inscriptional", ["heading"], [400]],
  ["Della Respira", "serif", ["heading"], [400]],
];

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const googleFontsSlug = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

function axisSpec(styles) {
  const tuples = styles
    .map((s) => (typeof s === "string" ? [1, Number(s.slice(0, -1))] : [0, s]))
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const hasItalic = tuples.some(([i]) => i);
  return hasItalic ? `ital,wght@${tuples.map(([i, w]) => `${i},${w}`).join(";")}` : `wght@${tuples.map(([, w]) => w).join(";")}`;
}

const css = [];
const catalog = [];

for (const [family, category, roles, styles] of LIST) {
  const url = `https://fonts.googleapis.com/css2?family=${family.replaceAll(" ", "+")}:${axisSpec(styles)}&display=swap`;
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`${family}: ${res.status} ${await res.text()}`);
  const text = await res.text();
  const blocks = [...text.matchAll(/\/\* latin \*\/\s*@font-face \{([^}]*)\}/g)].map((m) => m[1]);
  const dir = `public/fonts/${slug(family)}`;
  await mkdir(dir, { recursive: true });
  const upstream = `https://github.com/google/fonts/tree/main/ofl/${googleFontsSlug(family)}`;
  const licenceResponse = await fetch(`https://raw.githubusercontent.com/google/fonts/main/ofl/${googleFontsSlug(family)}/OFL.txt`);
  if (!licenceResponse.ok) throw new Error(`${family}: upstream OFL.txt ${licenceResponse.status}`);
  const licence = (await licenceResponse.text()).replace(/\r\n?/g, "\n").replace(/[ \t]+$/gm, "");
  await writeFile(`${dir}/OFL.txt`, licence);
  const faces = [];
  const canonical = new Map();
  for (const b of blocks) {
    const style = /font-style: (\w+)/.exec(b)[1];
    const weight = /font-weight: (\d+)/.exec(b)[1];
    const src = /url\((https:[^)]+\.woff2)\)/.exec(b)[1];
    const file = `${weight}${style === "italic" ? "i" : ""}.woff2`;
    const buf = Buffer.from(await (await fetch(src)).arrayBuffer());
    await writeFile(`${dir}/${file}`, buf);
    const sha256 = createHash("sha256").update(buf).digest("hex");
    const canonicalFile = canonical.get(sha256) ?? file;
    canonical.set(sha256, canonicalFile);
    const range = /unicode-range: ([^;]+);/.exec(b)?.[1];
    css.push(
      `@font-face{font-family:"${family}";font-style:${style};font-weight:${weight};font-display:swap;src:url(/fonts/${slug(family)}/${canonicalFile}) format("woff2");${range ? `unicode-range:${range};` : ""}}`,
    );
    faces.push({ weight: Number(weight), italic: style === "italic", file: `/fonts/${slug(family)}/${canonicalFile}`, bytes: buf.length, sha256 });
  }
  if (!faces.length) throw new Error(`${family}: no latin faces`);
  catalog.push({
    family,
    category,
    roles,
    licence: "OFL-1.1",
    licenceSource: upstream,
    licenceFile: `/fonts/${slug(family)}/OFL.txt`,
    retired: false,
    faces,
  });
  console.log(family, faces.map((f) => `${f.weight}${f.italic ? "i" : ""}`).join(" "));
}

await writeFile("lib/font-faces.css", css.join("\n") + "\n");
await writeFile("lib/font-catalog.json", JSON.stringify(catalog, null, 2) + "\n");
console.log(`${catalog.length} families`);
