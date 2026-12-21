import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { arrivalOf, landingAfterSignIn, safeNext } from "@/src/auth/safe-next";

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

  it("keeps the open flag on a back cover, and still refuses another site", () => {
    expect(landingAfterSignIn("/t/the-lamp-room-1a2b3c4d?open=1")).toBe("/t/the-lamp-room-1a2b3c4d?open=1");
    expect(landingAfterSignIn("https://evil.com/t/the-lamp-room-1a2b3c4d?open=1")).toBe("/");
    expect(landingAfterSignIn("//evil.com/t/the-lamp-room-1a2b3c4d?open=1")).toBe("/");
  });
});

describe("arrivalOf", () => {
  it("opens the book once for a signed-in reader, and strips the flag, keeping the rest of the address", () => {
    const arrived = arrivalOf("https://ifstori.website/t/the-lamp-room-1a2b3c4d?open=1&tab=2#top", true);
    expect(arrived).toEqual({ href: "/t/the-lamp-room-1a2b3c4d?tab=2#top", open: true });
    expect(arrivalOf(arrived!.href, true)).toBeNull();
  });

  it("strips the flag for a reader who is not signed in, but does not open the book", () => {
    expect(arrivalOf("/t/the-lamp-room-1a2b3c4d?open=1", false)).toEqual({ href: "/t/the-lamp-room-1a2b3c4d", open: false });
  });

  it("does nothing for an address without the flag", () => {
    expect(arrivalOf("/t/the-lamp-room-1a2b3c4d", true)).toBeNull();
    expect(arrivalOf("/t/the-lamp-room-1a2b3c4d?open=0", true)).toBeNull();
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
