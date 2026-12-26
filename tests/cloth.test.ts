// The cloth books are bound in (lib/cloth.ts): readable on any colour an author picks, steady, and told apart within a world.
import { describe, expect, it } from "vitest";
import { bindingOf, clothOf, MOTIFS, spineWidth } from "@/lib/cloth";
import { kitFromLook, kitOf, lookOfKit } from "@/lib/kit";
import { contrast } from "@/lib/look";
import { checkEntry } from "@/src/library/schema";
import { NEUTRAL_LOOK } from "@/src/looks/current";

describe("a book's binding", () => {
  it("keeps its ink readable on both its colours, whatever colour and motif the author chose", () => {
    const colours = ["#000000", "#ffffff", "#808080", "#ff0000", "#00ff00", "#0000ff", "#ffff00", "#a34d17", "#4664b3"];
    for (const color of colours) {
      for (const motif of MOTIFS) {
        for (let i = 0; i < 12; i++) {
          const b = bindingOf(`a-book-${i}`, { color, motif })!;
          expect(contrast(b.ink, b.band)).toBeGreaterThanOrEqual(4.5);
          expect(contrast(b.figureInk, b.figure)).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it("is the same every time for one book, and differs between a world's books", () => {
    const cloth = clothOf(NEUTRAL_LOOK, "a world");
    expect(bindingOf("the-lamp-room", cloth)).toEqual(bindingOf("the-lamp-room", cloth));
    const looks = Array.from({ length: 20 }, (_, i) => bindingOf(`book-${i}`, cloth)!);
    expect(new Set(looks.map((b) => b.band)).size).toBeGreaterThan(4);
    // On a light page and on a dark one, one of its two colours shows.
    for (const b of looks) expect(contrast(b.dark, b.light)).toBeGreaterThan(2);
    // A world's own cloth is always a dark one, printed in white.
    for (let i = 0; i < 20; i++) expect(bindingOf(`world-${i}`, cloth, true)!.ink).toBe("#ffffff");
    expect(new Set(looks.map((b) => `${b.image}${b.repeat}${b.spine}`)).size).toBeGreaterThan(15);
  });

  it("is none for a cloth that is not one, so a damaged record cannot put its text on the page", () => {
    expect(bindingOf("a", { color: "red;background:url(x)", motif: "scales" })).toBeNull();
    expect(bindingOf("a", { color: "#112233", motif: "plaid" as never })).toBeNull();
    expect(bindingOf("a", null)).toBeNull();
  });
});

describe("a world with stamps of its own", () => {
  const stamp = (of: string) => ({ of, mirror: true, shapes: [{ kind: "curve" as const, points: [[50, 6], [90, 50], [50, 94]], paint: "solid" as const }] });
  const own = (color: string, foil: string) => ({ color, foil, motif: "stamped" as const, stamps: { emblem: stamp("A bell"), companion: stamp("A leaf"), repeats: ["lattice" as const, "arcade" as const], boards: ["framed" as const, "label" as const] } });

  it("gives each book its own mix of the world's few repeats, boards and colours, readable whatever the model chose", () => {
    for (const [color, foil] of [["#000000", "#ffffff"], ["#ffffff", "#ffffff"], ["#808080", "#7f7f7f"], ["#ffe000", "#fff200"], ["#23465a", "#e8c46a"]]) {
      const books = Array.from({ length: 24 }, (_, i) => bindingOf(`book-${i}`, own(color, foil))!);
      for (const b of books) {
        expect(contrast(b.ink, b.band)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(b.figureInk, b.figure)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(b.band, b.figure)).toBeGreaterThanOrEqual(2);
      }
      expect(new Set(books.map((b) => b.board))).toEqual(new Set(["framed", "label"]));
      expect(new Set(books.map((b) => `${b.band}${b.image}${b.repeat}${b.board}`)).size).toBeGreaterThan(18);
    }
    // The world itself wears exactly the cloth it was given.
    expect(bindingOf("world", own("#23465a", "#e8c46a"), true)).toMatchObject({ band: "#23465a", figure: "#e8c46a" });
  });

  it("draws only what the schema lets through: a stamp is numbers and names, never markup", () => {
    const cloth = own("#23465a", "#e8c46a");
    const bad = { ...cloth, stamps: { ...cloth.stamps, emblem: { ...cloth.stamps.emblem, shapes: [{ kind: "line", points: [["0\"/><script>", 1], [2, 3]], paint: "solid" }] } } };
    expect(bindingOf("a", bad as never)).toBeNull();
    expect(bindingOf("a", cloth)!.image).not.toContain("bell");
  });
});

describe("a world's cloth", () => {
  it("is the author's when the kit names one, through both forms a look is kept in", () => {
    const cover = { color: "#225588", motif: "fans" as const };
    const { family, weight, tracking } = NEUTRAL_LOOK.heading;
    const worn = { ...cover, face: { family, weight, tracking } };
    const kit = kitOf({ ...kitFromLook(NEUTRAL_LOOK), cover })!;
    expect(clothOf(kit, "w")).toEqual(worn);
    expect(clothOf(kitFromLook(lookOfKit(kit)), "w")).toEqual(worn);
  });

  it("is taken from the look otherwise, and two worlds with the same look or none do not match", () => {
    expect(clothOf(NEUTRAL_LOOK, "one")).not.toEqual(clothOf(NEUTRAL_LOOK, "two"));
    expect(clothOf(null, "one")).not.toEqual(clothOf(null, "two"));
  });
});

it("makes a longer book thicker without letting a very long one dwarf the shelf", () => {
  expect([4, 7, 12, 30, 100].map(spineWidth)).toEqual([45, 52, 60, 72, 88]);
  expect(spineWidth(5000)).toBe(96);
});

it("stays with a book saved to an account, and a cloth we no longer have never stops the book being saved", () => {
  const saved = (cloth: unknown) => {
    const kept = checkEntry({ key: "eoo:edition:the-ledger-1", value: JSON.stringify({ title: "The Ledger", readAt: 1, cloth }) }, 2);
    if (!kept.ok) throw new Error(kept.error);
    return JSON.parse(kept.entry.value);
  };
  expect(saved({ color: "#225588", motif: "fans" }).cloth).toEqual({ color: "#225588", motif: "fans" });
  // A face goes into the page's style, so only a plain name is kept.
  const face = { family: "Zilla Slab", weight: 700, tracking: 0 };
  expect(saved({ color: "#225588", motif: "fans", face }).cloth.face).toEqual(face);
  expect(saved({ color: "#225588", motif: "fans", face: { ...face, family: 'x";background:url(y)' } }).cloth).toEqual({ color: "#225588", motif: "fans" });
  expect(saved({ color: "#225588", motif: "paisley" })).toEqual({ title: "The Ledger", readAt: 1 });
});
