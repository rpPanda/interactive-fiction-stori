// G12: the strict SVG sanitiser, and the curated ornament library that must pass it.
import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { kitFromLook } from "@/lib/kit";
import { ASSET_BYTES, ORNAMENT_MAX_BYTES } from "@/lib/kit-vocab";
import { NEUTRAL_LOOK } from "@/src/looks/current";
import { KIT_ORNAMENT, loadOrnament, ORNAMENT_LIBRARY, ornamentsOfKit, ornamentUrl } from "@/src/art/ornaments";
import { MAX_ELEMENTS, sanitizeSvg } from "@/src/art/sanitize";

const NS = 'xmlns="http://www.w3.org/2000/svg"';
const svg = (inner: string, attrs = "") => `<svg ${NS} viewBox="0 0 24 24"${attrs}>${inner}</svg>`;
const refused = (input: string) => {
  const out = sanitizeSvg(input);
  expect(out.ok, input).toBe(false);
  return out.ok ? [] : out.problems.join(" | ");
};

describe("the SVG sanitiser", () => {
  it("rebuilds a plain ornament of paths and basic shapes, in the ink only", () => {
    const out = sanitizeSvg(svg('<g fill="currentColor"><path d="M2 2L10 2 6 9z"/><circle cx="12" cy="12" r="3"/><rect x="1" y="1" width="4" height="4" rx="1"/></g><path d="M0 0H5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" transform="matrix(-1 0 0 1 24 0)"/>'));
    expect(out).toEqual({ ok: true, bytes: expect.any(Number), svg: expect.stringMatching(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 24 24"><g fill="currentColor"><path d="M2 2L10 2 6 9z"\/><circle cx="12" cy="12" r="3"\/>/) });
  });

  it("refuses script, foreignObject, styles, links, images and text, by name", () => {
    expect(refused(svg("<script>alert(1)</script>"))).toMatch(/<script> is not an allowed element/);
    expect(refused(svg('<foreignObject width="10" height="10"><div/></foreignObject>'))).toMatch(/<foreignObject> is not an allowed element/);
    expect(refused(svg("<style>path{fill:red}</style>"))).toMatch(/<style>/);
    expect(refused(svg('<use href="#a"/>'))).toMatch(/<use>/);
    expect(refused(svg('<image href="https://x.test/a.png"/>'))).toMatch(/<image>/);
    expect(refused(svg('<a href="https://x.test"><path d="M0 0"/></a>'))).toMatch(/<a>/);
    expect(refused(svg("<text>hello</text>"))).toMatch(/<text>/);
    expect(refused(svg("<animate attributeName=\"d\"/>"))).toMatch(/<animate>/);
    expect(refused(svg("<SCRIPT>1</SCRIPT>"))).toMatch(/not an allowed element/);
    expect(refused(svg("hello"))).toMatch(/holds text/);
  });

  it("refuses an event attribute, a reference, a style, and a value that is not geometry", () => {
    expect(refused(svg('<path d="M0 0" onload="alert(1)"/>'))).toMatch(/event attribute onload/);
    expect(refused(svg('<path d="M0 0" onclick="x"/>'))).toMatch(/event attribute onclick/);
    expect(refused(svg('<path d="M0 0" href="https://x.test"/>'))).toMatch(/reference href/);
    expect(refused(svg('<path d="M0 0" xlink:href="#a"/>'))).toMatch(/reference xlink:href/);
    expect(refused(svg('<path d="M0 0" style="fill:red"/>'))).toMatch(/style/);
    expect(refused(svg('<path d="M0 0" class="a" id="b"/>'))).toMatch(/not need/);
    expect(refused(svg('<path d="M0 0" fill="url(#g)"/>'))).toMatch(/<path fill> has a value that is not allowed/);
    expect(refused(svg('<path d="M0 0" fill="red"/>'))).toMatch(/<path fill> has a value that is not allowed/);
    expect(refused(svg('<path d="javascript:alert(1)"/>'))).toMatch(/<path d> has a value that is not allowed/);
    expect(refused(svg('<path d="M0 0" transform="translate(1) scale(url(x))"/>'))).toMatch(/transform/);
    expect(refused(`<svg ${NS} viewBox="0 0 24 24" xmlns:xlink="http://www.w3.org/1999/xlink"/>`)).toMatch(/reference xmlns:xlink/);
    expect(refused(`<svg xmlns="http://evil.test/svg" viewBox="0 0 24 24"/>`)).toMatch(/<svg xmlns> has a value/);
  });

  it("refuses declarations, entities, comments, a second root, a nested svg, unbalanced tags and a root that is not svg", () => {
    expect(refused(`<!DOCTYPE svg [<!ENTITY x "y">]>${svg("")}`)).toMatch(/declaration/);
    expect(refused(`<?xml version="1.0"?>${svg("")}`)).toMatch(/declaration/);
    expect(refused(svg("<!-- hi --><path d=\"M0 0\"/>"))).toMatch(/declaration, comment/);
    expect(refused(svg("<![CDATA[x]]>"))).toMatch(/declaration, comment/);
    expect(refused(svg('<path d="M0 0&#x41;"/>'))).toMatch(/<path d> has a value/);
    expect(refused(svg("") + svg(""))).toMatch(/more than one root/);
    expect(refused(svg("<svg/>"))).toMatch(/inside an <svg>/);
    expect(refused(`<svg ${NS} viewBox="0 0 24 24"><g><path d="M0 0"/>`)).toMatch(/left open/);
    expect(refused(svg("<g><path d=\"M0 0\"/>"))).toMatch(/does not match/);
    expect(refused(svg("</g>"))).toMatch(/does not match/);
    expect(refused('<g><path d="M0 0"/></g>')).toMatch(/root is not <svg>/);
    expect(refused("")).toMatch(/no <svg>/);
    expect(refused(svg('<path d="M0 0" fill=currentColor/>'))).toMatch(/plain tag with quoted attributes/);
  });

  it("refuses an SVG over the byte size cap, or with too many elements", () => {
    expect(refused(svg(`<path d="M0 0${" L1 1".repeat(ORNAMENT_MAX_BYTES / 4)}"/>`))).toMatch(new RegExp(`over ${ORNAMENT_MAX_BYTES} bytes`));
    expect(sanitizeSvg(svg('<path d="M0 0L1 1L2 2L3 3L4 4"/>'), 60)).toEqual({ ok: false, problems: ["the SVG is over 60 bytes"] });
    expect(sanitizeSvg(svg('<path d="M0 0"/>'.repeat(MAX_ELEMENTS + 1)), 20_000)).toEqual({ ok: false, problems: [`the SVG has more than ${MAX_ELEMENTS} elements`] });
  });

  it("knows only the names it lists: an inherited one (constructor, toString, __proto__) is neither an element nor an attribute, and is refused, never passed or thrown", () => {
    const inherited = ["constructor", "toString", "valueOf", "hasOwnProperty", "isPrototypeOf", "propertyIsEnumerable", "toLocaleString", "__proto__", "__defineGetter__"];
    for (const name of inherited) {
      // As an attribute, on the root and on a shape.
      expect(refused(svg(`<path d="M0 0" ${name}="x"/>`)), `${name} on a path`).toMatch(new RegExp(`<path> has the attribute ${name}, which is not allowed`));
      expect(refused(`<svg ${NS} viewBox="0 0 24 24" ${name}="1"/>`), `${name} on the root`).toMatch(new RegExp(`has the attribute ${name}`));
      // As an element, open, empty, closing and as the root.
      if (!name.startsWith("__")) {
        expect(refused(svg(`<${name}/>`)), `<${name}>`).toMatch(new RegExp(`<${name}> is not an allowed element`));
        expect(refused(svg(`<g></${name}></g>`)), `</${name}>`).toMatch(/is not an allowed element/);
        expect(refused(`<${name} ${NS}/>`), `root ${name}`).toMatch(/is not an allowed element/);
      } else {
        expect(refused(svg(`<${name}/>`)), `<${name}>`).toMatch(/not a plain tag/);
      }
    }
    // The ones that are listed still pass, and an attribute of another element is not borrowed.
    expect(sanitizeSvg(svg('<path d="M0 0" fill="none"/>')).ok).toBe(true);
    expect(refused(svg('<path d="M0 0" cx="1"/>'))).toMatch(/<path> has the attribute cx/);
    expect(refused(svg('<circle cx="1" cy="1" r="1" d="M0 0"/>'))).toMatch(/<circle> has the attribute d/);
  });

  it("refuses a closing tag that carries anything, and an empty one", () => {
    expect(refused(svg('<g></g onload="alert(1)">'))).toMatch(/<\/g> carries attributes or ends as an empty tag/);
    expect(refused(svg('<g></g fill="none">'))).toMatch(/carries attributes/);
    expect(refused(`<svg ${NS} viewBox="0 0 24 24"></svg href="x">`)).toMatch(/carries attributes/);
    expect(refused(svg("<g></g/>"))).toMatch(/carries attributes or ends as an empty tag/);
    expect(sanitizeSvg(svg("<g></g >")).ok).toBe(true);
  });

  it("answers any input with a verdict and never throws, whatever it is given", () => {
    const hostile: unknown[] = [null, undefined, 42, true, {}, [], ["<svg/>"], Symbol.iterator.toString(), { toString: () => "<svg/>" }, "", " ", "<", "<>", "</>", "<svg", "<svg ", `<svg ${NS}`, "\u0000", "<svg\u0000/>", "<".repeat(5000), "&".repeat(5000), `<svg ${NS} ${"a".repeat(3000)}="1"/>`, `<svg ${NS}>${"<g>".repeat(200)}`];
    for (const input of hostile) {
      expect(() => sanitizeSvg(input as string), String(input).slice(0, 30)).not.toThrow();
      const out = sanitizeSvg(input as string);
      expect(out.ok === false || typeof out.svg === "string").toBe(true);
    }
    expect(sanitizeSvg(null as never)).toEqual({ ok: false, problems: ["the SVG is not text"] });
    // A size cap that is not a number is a refusal too.
    expect(() => sanitizeSvg(svg(""), Number.NaN)).not.toThrow();
  });

  it("never lets anything it did not understand through: the output is built from the tree", () => {
    const out = sanitizeSvg(svg('<path d="M0 0L5 5" fill="currentColor"/>  \n  '));
    expect(out.ok && out.svg).toBe(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0L5 5" fill="currentColor"/></svg>`);
  });
});

describe("the ornament library", () => {
  const dir = path.join(process.cwd(), "public", "ornaments");
  const files = readdirSync(dir).filter((f) => f.endsWith(".svg")).map((f) => f.slice(0, -4)).sort();

  it("holds 8 to 12 hand-drawn ornaments, each a file, each of a family, with an address", () => {
    expect(ORNAMENT_LIBRARY.map((i) => i.id).sort()).toEqual(files);
    expect(files.length).toBeGreaterThanOrEqual(8);
    expect(files.length).toBeLessThanOrEqual(12);
    expect(new Set(ORNAMENT_LIBRARY.map((i) => i.family))).toEqual(new Set(["fleuron", "rule", "mark", "frame"]));
    expect(ornamentUrl("fleuron")).toBe("/ornaments/fleuron.svg");
  });

  it("passes the sanitiser at the ornament size, and draws in the ink only", async () => {
    for (const { id } of ORNAMENT_LIBRARY) {
      const out = await loadOrnament(id);
      expect(out, id).not.toBeNull();
      expect(new TextEncoder().encode(out!).length, id).toBeLessThanOrEqual(ORNAMENT_MAX_BYTES);
      expect(out, id).not.toMatch(/#[0-9a-f]{3,8}|rgb|url\(/i);
    }
    expect(await loadOrnament("../../package")).toBeNull();
  });

  it("is what the kit's ornament variables draw, within the size the kit's budget gives each", async () => {
    for (const [asset, id] of Object.entries(KIT_ORNAMENT)) {
      const bytes = new TextEncoder().encode((await loadOrnament(id))!).length;
      expect(bytes, asset).toBeLessThanOrEqual(ASSET_BYTES[asset]);
    }
    const kit = kitFromLook(NEUTRAL_LOOK);
    kit.breaks.scene = "fleuron";
    kit.choices.mark = "manicule";
    kit.openings.headpiece = "ornament";
    expect(ornamentsOfKit(kit).map((o) => [o.asset, o.item.id])).toEqual([
      ["ornament:fleuron", "fleuron"],
      ["ornament:headpiece", "rule"],
      ["ornament:manicule", "manicule"],
    ]);
  });
});
