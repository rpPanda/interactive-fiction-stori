import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// The builder must not know which book it is reading.
const PRODUCT_DIRS = ["src", "app"];
const FORBIDDEN_IMPORTS = /from\s+["'](@\/)?(\.\.\/)*(eval|fixtures)\//;
const TEST_BOOK_NAMES = /\b(Sherlock|Holmes|Watson|Baker Street|Moriarty|Lestrade|Bennet|Darcy|Bingley|Wickham|Longbourn|Pemberley|Netherfield)\b/;

function files(dir: string): string[] {
  try {
    return readdirSync(dir).flatMap((name) => {
      const full = path.join(dir, name);
      return statSync(full).isDirectory() ? files(full) : /\.(ts|tsx)$/.test(name) ? [full] : [];
    });
  } catch {
    return [];
  }
}

describe("no book-specific code", () => {
  const sources = PRODUCT_DIRS.flatMap(files);

  it("product code never imports answer keys or fixtures", () => {
    expect(sources.filter((f) => FORBIDDEN_IMPORTS.test(readFileSync(f, "utf8")))).toEqual([]);
  });

  it("product code never names a test book's characters or places", () => {
    expect(sources.filter((f) => TEST_BOOK_NAMES.test(readFileSync(f, "utf8")))).toEqual([]);
  });
});
