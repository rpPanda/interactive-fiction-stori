import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { landingAfterSignIn, safeNext } from "@/src/auth/safe-next";

describe("safeNext", () => {
  it.each([
    "//evil.com",
    "/\\evil.com",
    "https://evil.com",
    "/%0d%0aLocation:x",
    "javascript:x",
    "/.//evil.com",
    "/a\nb",
    "/a%5Cb",
    "evil.com",
    "",
    `/${"a".repeat(512)}`,
  ])("sends %j to the front page", (raw) => {
    expect(safeNext(raw)).toBe("/");
  });

  it("sends a missing value to the front page", () => {
    expect(safeNext(null)).toBe("/");
    expect(safeNext(undefined)).toBe("/");
  });

  it("keeps a path, its query and its fragment", () => {
    expect(safeNext("/worlds/W?x=1#y")).toBe("/worlds/W?x=1#y");
    expect(safeNext("/books")).toBe("/books");
  });

  it("does not send a signed-in reader back to the sign-in pages", () => {
    expect(landingAfterSignIn("/sign-in?next=/books")).toBe("/");
    expect(landingAfterSignIn("/sign-up")).toBe("/");
    expect(landingAfterSignIn("/account")).toBe("/account");
  });
});

describe("password inputs", () => {
  const sources = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      return entry.isDirectory() ? sources(full) : /\.tsx$/.test(entry.name) ? [full] : [];
    });

  it("are never named, so a native submit before the page is live cannot carry a password into a URL or a body", () => {
    const tags = ["app", "components"].flatMap(sources).flatMap((file) => {
      const found = readFileSync(file, "utf8").match(/<(?:PasswordField|input)\b[^>]*>/g) ?? [];
      return found.filter((tag) => /^<PasswordField\b/.test(tag) || /\btype=["']password["']/.test(tag)).map((tag) => ({ file, tag }));
    });
    expect(tags.length).toBeGreaterThan(0);
    expect(tags.filter(({ tag }) => /\sname=/.test(tag)).map(({ file }) => file)).toEqual([]);
  });
});
