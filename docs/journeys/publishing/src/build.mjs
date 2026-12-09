// Builds the self-contained publishing mockups: inlines the reader's shared CSS, fonts, pictures and brand marks into each page.
// Run: node docs/journeys/publishing/src/build.mjs
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const reader = join(here, "..", "..", "reader", "src");
const assets = join(reader, "assets");
const out = join(here, "..");
const mime = { woff2: "font/woff2", jpg: "image/jpeg", svg: "image/svg+xml" };
const dataUri = (name) => `data:${mime[name.split(".").pop()]};base64,${readFileSync(join(assets, name)).toString("base64")}`;

const svgInner = (name) =>
  readFileSync(join(assets, name), "utf8")
    .replace(/<title[^>]*>.*?<\/title>/, "")
    .replace(/ role="img" aria-labelledby="t"/, ' aria-hidden="true"');

const mark = `<svg class="mk" viewBox="0 0 60 100" aria-hidden="true"><path d="M30,0h16v40h-16V16L14,27V11zM4,45h52v10h-52zM30,60h16v40h-16V76L14,87V71z"/></svg>`;

// Pages show a state from the address's #hash. data-show="a b" shows only in those states; data-hide hides in them.
const states = `<script>
(function () {
  function apply() {
    var nav = document.querySelectorAll('[data-states] a');
    var state = location.hash.slice(1) || (nav[0] && nav[0].getAttribute('href').slice(1)) || '';
    document.body.dataset.state = state;
    document.querySelectorAll('[data-show]').forEach(function (el) { el.hidden = el.dataset.show.split(' ').indexOf(state) < 0; });
    document.querySelectorAll('[data-hide]').forEach(function (el) { el.hidden = el.dataset.hide.split(' ').indexOf(state) >= 0; });
    nav.forEach(function (a) { if (a.getAttribute('href') === '#' + state) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
    document.dispatchEvent(new CustomEvent('mockstate', { detail: state }));
  }
  addEventListener('hashchange', apply);
  apply();
})();
</script>`;

const shared = readFileSync(join(reader, "shared.css"), "utf8");
const fill = (text) =>
  text
    .replaceAll("{{CSS}}", shared)
    .replaceAll("{{LOGO}}", svgInner("logo.svg"))
    .replaceAll("{{MARK}}", mark)
    .replaceAll("{{STATES}}", states)
    .replace(/\{\{(?:FONT|IMG):([^}]+)\}\}/g, (_, name) => dataUri(name));

for (const file of readdirSync(here).filter((f) => f.endsWith(".html"))) {
  writeFileSync(join(out, file), fill(fill(readFileSync(join(here, file), "utf8"))));
  console.log("built", file);
}
