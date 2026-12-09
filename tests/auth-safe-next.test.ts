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
