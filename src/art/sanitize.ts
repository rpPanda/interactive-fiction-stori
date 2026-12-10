// The strict SVG sanitiser (plan/book-engine/g-art-and-vibe.md, G12): the only way a model's SVG may reach the page. It does not
// clean markup, it rebuilds it: the input is read into a tree of allowed elements with allowed attributes whose values match a
// tight pattern, and the SVG returned is serialised from that tree alone, so nothing that was not understood survives. Paths
// and basic shapes only; no script, style, text, foreignObject, image, use, link, external reference, entity, comment or
// event attribute; colours only the ink (currentColor) or none, so an ornament always follows the page's inks, by night too; a
// size cap in bytes. Anything else is a problem, and a problem means the SVG is refused whole. Pure; no DOM, so it runs on Workers.

import { ORNAMENT_MAX_BYTES } from "@/lib/kit-vocab";

export const MAX_ELEMENTS = 80;
const MAX_VALUE = 3_000;

const NUMBER = /^-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?$/i;
const LENGTH = /^-?(?:\d+\.?\d*|\.\d+)(?:px|em|rem)?$/;
const PATH_DATA = /^[MmLlHhVvCcSsQqTtAaZz0-9eE+\-., \t\r\n]+$/;
const POINTS = /^[0-9eE+\-., \t\r\n]+$/;
const VIEW_BOX = /^-?[\d.]+(?:[ ,]+-?[\d.]+){3}$/;
const TRANSFORM = /^(?:\s*(?:translate|scale|rotate|matrix|skewX|skewY)\(\s*-?[\d.]+(?:\s*[ ,]\s*-?[\d.]+){0,5}\s*\))+\s*$/;
const PAINT = /^(?:none|currentColor)$/;
const SVG_NS = "http://www.w3.org/2000/svg";

const number = (v: string) => NUMBER.test(v);
const one = (v: string, ok: readonly string[]) => ok.includes(v);

/** The attributes each element may carry, each with the pattern its value must match. */
const SHAPE_COMMON: Record<string, (v: string) => boolean> = {
  fill: (v) => PAINT.test(v),
  stroke: (v) => PAINT.test(v),
  "stroke-width": number,
  "stroke-linecap": (v) => one(v, ["butt", "round", "square"]),
  "stroke-linejoin": (v) => one(v, ["miter", "round", "bevel"]),
  "stroke-miterlimit": number,
  "fill-rule": (v) => one(v, ["nonzero", "evenodd"]),
  "clip-rule": (v) => one(v, ["nonzero", "evenodd"]),
  opacity: number,
  "fill-opacity": number,
  "stroke-opacity": number,
  transform: (v) => TRANSFORM.test(v),
};

const ELEMENTS: Record<string, Record<string, (v: string) => boolean>> = {
  svg: {
    xmlns: (v) => v === SVG_NS,
    viewBox: (v) => VIEW_BOX.test(v),
    width: (v) => LENGTH.test(v),
    height: (v) => LENGTH.test(v),
    fill: (v) => PAINT.test(v),
    stroke: (v) => PAINT.test(v),
    "stroke-width": number,
  },
  g: SHAPE_COMMON,
  path: { ...SHAPE_COMMON, d: (v) => PATH_DATA.test(v) },
  rect: { ...SHAPE_COMMON, x: number, y: number, width: number, height: number, rx: number, ry: number },
  circle: { ...SHAPE_COMMON, cx: number, cy: number, r: number },
  ellipse: { ...SHAPE_COMMON, cx: number, cy: number, rx: number, ry: number },
  line: { ...SHAPE_COMMON, x1: number, y1: number, x2: number, y2: number },
  polyline: { ...SHAPE_COMMON, points: (v) => POINTS.test(v) },
  polygon: { ...SHAPE_COMMON, points: (v) => POINTS.test(v) },
};

interface Node {
  name: string;
  attrs: [string, string][];
  children: Node[];
}

export type Sanitized = { ok: true; svg: string; bytes: number } | { ok: false; problems: string[] };

const TAG = /^<(\/?)([A-Za-z][A-Za-z0-9:_-]*)((?:\s+[A-Za-z:_][A-Za-z0-9:_.-]*\s*=\s*(?:"[^"<>]*"|'[^'<>]*'))*)\s*(\/?)>/;
const ATTR = /([A-Za-z:_][A-Za-z0-9:_.-]*)\s*=\s*(?:"([^"<>]*)"|'([^'<>]*)')/g;

/** Why an attribute is refused, in words that name the class of danger when it is one. */
function refusal(element: string, name: string): string {
  if (/^on/i.test(name)) return `<${element}> has the event attribute ${name}`;
  if (/href|src|^xlink|^xml/i.test(name)) return `<${element}> has the reference ${name}`;
  if (/^(style|class|id)$/i.test(name)) return `<${element}> has ${name}, which a picture of ink does not need`;
  return `<${element}> has the attribute ${name}, which is not allowed`;
}

/**
 * The SVG as an allowed tree, or why not. `maxBytes` is the size cap on the input and the output (an ornament's, by default).
 * Whatever it is given, it answers: input it cannot make sense of is refused, never thrown at the caller.
 */
export function sanitizeSvg(input: string, maxBytes = ORNAMENT_MAX_BYTES): Sanitized {
  try {
    return read(input, maxBytes);
  } catch {
    return { ok: false, problems: ["the SVG could not be read"] };
  }
}

function read(input: string, maxBytes: number): Sanitized {
  const problems: string[] = [];
  const fail = (message: string) => {
    if (!problems.includes(message)) problems.push(message);
  };
  if (typeof input !== "string") return { ok: false, problems: ["the SVG is not text"] };
  if (new TextEncoder().encode(input).length > maxBytes) return { ok: false, problems: [`the SVG is over ${maxBytes} bytes`] };
  const text = input.trim();
  let at = 0;
  let root: Node | null = null;
  const stack: Node[] = [];
  let count = 0;

  while (at < text.length && problems.length === 0) {
    if (text[at] !== "<") {
      const next = text.indexOf("<", at);
      const between = text.slice(at, next < 0 ? text.length : next);
      if (between.trim()) fail("the SVG holds text, which an ornament does not carry");
      at = next < 0 ? text.length : next;
      continue;
    }
    if (/^<[!?]/.test(text.slice(at, at + 2))) {
      fail("the SVG holds a declaration, comment, entity or instruction");
      break;
    }
    const found = TAG.exec(text.slice(at));
    if (!found) {
      fail("the SVG holds markup that is not a plain tag with quoted attributes");
      break;
    }
    const [whole, closing, name, rest, selfClosing] = found;
    at += whole.length;
    // Own names only: an inherited one ("constructor", "toString") is no element and no attribute.
    const allowed = Object.hasOwn(ELEMENTS, name) ? ELEMENTS[name] : undefined;
    if (!allowed) {
      fail(`<${name}> is not an allowed element`);
      break;
    }
    if (closing) {
      if (rest.trim() || selfClosing) fail(`</${name}> carries attributes or ends as an empty tag`);
      else if (stack.pop()?.name !== name) fail(`</${name}> does not match the tag that is open`);
      continue;
    }
    if (++count > MAX_ELEMENTS) {
      fail(`the SVG has more than ${MAX_ELEMENTS} elements`);
      break;
    }
    const node: Node = { name, attrs: [], children: [] };
    for (const m of rest.matchAll(ATTR)) {
      const [, attr, double, single] = m;
      const value = (double ?? single).trim();
      const check = Object.hasOwn(allowed, attr) ? allowed[attr] : undefined;
      if (!check) fail(refusal(name, attr));
      else if (value.length > MAX_VALUE || !check(value)) fail(`<${name} ${attr}> has a value that is not allowed`);
      else if (node.attrs.some(([n]) => n === attr)) fail(`<${name}> has ${attr} twice`);
      else node.attrs.push([attr, value]);
    }
    if (stack.length === 0) {
      if (root) fail("the SVG has more than one root");
      else if (name !== "svg") fail("the root is not <svg>");
      root = node;
    } else {
      if (name === "svg") fail("an <svg> inside an <svg> is not allowed");
      stack.at(-1)!.children.push(node);
    }
    if (!selfClosing) stack.push(node);
  }
  if (problems.length === 0 && (stack.length || !root)) fail(root ? "a tag is left open" : "there is no <svg>");
  if (problems.length || !root) return { ok: false, problems };

  const svg = write(root, true);
  const bytes = new TextEncoder().encode(svg).length;
  return bytes > maxBytes ? { ok: false, problems: [`the SVG is over ${maxBytes} bytes`] } : { ok: true, svg, bytes };
}

function write(node: Node, top = false): string {
  const attrs = [...(top ? ([["xmlns", SVG_NS]] as [string, string][]) : []), ...node.attrs.filter(([n]) => !(top && n === "xmlns"))];
  const open = `<${node.name}${attrs.map(([n, v]) => ` ${n}="${v}"`).join("")}`;
  return node.children.length ? `${open}>${node.children.map((c) => write(c)).join("")}</${node.name}>` : `${open}/>`;
}
