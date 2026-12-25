import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { arrivalOf, landingAfterSignIn, openIntentChoice, recordOpenIntent, safeNext, takeOpenIntent } from "@/src/auth/safe-next";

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

describe("takeOpenIntent", () => {
  const LAMP = "the-lamp-room-1a2b3c4d";
  const NOW = Date.parse("2026-12-21T12:00:00Z");
  const MINUTE = 60_000;
  const storage = () => {
    const items = new Map<string, string>();
    return {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
      removeItem: (key: string) => void items.delete(key),
    };
  };

  it("opens the book once after a recent click on this title's link", () => {
    const store = storage();
    recordOpenIntent(store, LAMP, NOW);
    expect(takeOpenIntent(store, LAMP, NOW + MINUTE)).toBe(true);
    expect(takeOpenIntent(store, LAMP, NOW + MINUTE)).toBe(false);
  });

  it("carries the choice made before the click, until the intent is taken, and none from an older or damaged record", () => {
    const store = storage();
    recordOpenIntent(store, LAMP, NOW, "keep-the-letter");
    expect(openIntentChoice(store)).toBe("keep-the-letter");
    expect(takeOpenIntent(store, LAMP, NOW + MINUTE)).toBe(true);
    expect(openIntentChoice(store)).toBeNull();
    recordOpenIntent(store, LAMP, NOW);
    expect(openIntentChoice(store)).toBeNull();
    store.setItem("eoo:open-intent", "{");
    expect(openIntentChoice(store)).toBeNull();
  });

  it("does not open another title's book", () => {
    const store = storage();
    recordOpenIntent(store, "the-shut-room-5e6f7a8b", NOW);
    expect(takeOpenIntent(store, LAMP, NOW + MINUTE)).toBe(false);
  });

  it("does not open the book from a click more than thirty minutes old", () => {
    const store = storage();
    recordOpenIntent(store, LAMP, NOW);
    expect(takeOpenIntent(store, LAMP, NOW + 31 * MINUTE)).toBe(false);
  });

  it("does not open the book without a click, even with the flag", () => {
    expect(arrivalOf(`/t/${LAMP}?open=1`, true)?.open).toBe(true);
    expect(takeOpenIntent(storage(), LAMP, NOW)).toBe(false);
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
