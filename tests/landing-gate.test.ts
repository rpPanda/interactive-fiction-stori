// The front page "/" is the one page the sign-in gate lets a signed-out visitor read: the page itself then shows them the
// signed-out landing (and a signed-in reader the shelf). Everything else, and every write, stays gated.
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it } from "vitest";
import { proxy } from "@/proxy";

const saved = { SITE_SIGNIN_REQUIRED: process.env.SITE_SIGNIN_REQUIRED, WORLD_EDITING: process.env.WORLD_EDITING };
afterEach(() => {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

const request = (path: string, method = "GET") => new NextRequest(`http://localhost:3000${path}`, { method });

async function outcome(path: string, method?: string) {
  const response = await proxy(request(path, method));
  if (response.headers.get("x-middleware-next")) return "next";
  const location = response.headers.get("location");
  return location ? `redirect ${new URL(location).pathname}${new URL(location).search}` : `refused ${response.status}`;
}

describe("the front page with the sign-in gate on", () => {
  it("lets a visitor without a session read it, with or without a query, and a head request", async () => {
    process.env.SITE_SIGNIN_REQUIRED = "on";
    expect(await outcome("/")).toBe("next");
    expect(await outcome("/?utm=x")).toBe("next");
    expect(await outcome("/", "HEAD")).toBe("next");
  });

  it("lets a visitor without a session read a title's back cover and its prepared first chapter, and no more of /t", async () => {
    process.env.SITE_SIGNIN_REQUIRED = "on";
    expect(await outcome("/t/some-title")).toBe("next");
    expect(await outcome("/t/some-title", "HEAD")).toBe("next");
    expect(await outcome("/t/some-title/first")).toBe("next");
    expect(await outcome("/t/some-title/read")).toBe("redirect /sign-in?next=%2Ft%2Fsome-title%2Fread");
    expect(await outcome("/t/some-title/edition")).toBe("redirect /sign-in?next=%2Ft%2Fsome-title%2Fedition");
    expect(await outcome("/t/some-title/first/more")).toBe("redirect /sign-in?next=%2Ft%2Fsome-title%2Ffirst%2Fmore");
  });

  it("lets a visitor without a session read a shared title's cover picture by GET or HEAD, and no other path under it", async () => {
    process.env.SITE_SIGNIN_REQUIRED = "on";
    expect(await outcome("/t/some-title/cover.png")).toBe("next");
    expect(await outcome("/t/some-title/cover.png", "HEAD")).toBe("next");
    expect(await outcome("/t/some-title/cover")).toBe("redirect /sign-in?next=%2Ft%2Fsome-title%2Fcover");
    expect(await outcome("/t/some-title/cover.png/more")).toBe("redirect /sign-in?next=%2Ft%2Fsome-title%2Fcover.png%2Fmore");
    expect(await outcome("/t/some-title/cover.png", "POST")).toBe("refused 401");
    // Not a cover address: the gate sends a signed-out visitor to sign in, with the slash kept. Next's built-in trailing-slash redirect
    // answers this address with a 308 to the path without the slash, which is admitted above, so the picture is the cover handler's own answer.
    expect(await outcome("/t/some-title/cover.png/")).toBe("redirect /sign-in/?next=%2Ft%2Fsome-title%2Fcover.png%2F");
    expect(await outcome("/t/some-title/COVER.PNG")).toMatch(/^redirect /);
    expect(await outcome("/t/some-title/cover%2Epng")).toMatch(/^redirect /);
  });

  it("refuses a write to a title or its first chapter with no session: 401, not a page", async () => {
    process.env.SITE_SIGNIN_REQUIRED = "on";
    expect(await outcome("/t/some-title", "POST")).toBe("refused 401");
    expect(await outcome("/t/some-title/first", "POST")).toBe("refused 401");
    expect(await outcome("/t/some-title/first", "PUT")).toBe("refused 401");
  });

  it("still gates every other page and every write, including a write to the front page", async () => {
    process.env.SITE_SIGNIN_REQUIRED = "on";
    expect(await outcome("/books")).toBe("redirect /sign-in?next=%2Fbooks");
    expect(await outcome("/w/some-world")).toBe("redirect /sign-in?next=%2Fw%2Fsome-world");
    expect(await outcome("/worlds")).toBe("redirect /sign-in?next=%2Fworlds");
    expect(await outcome("/", "POST")).toBe("refused 401");
  });

  it("does not open a path that merely starts with the front page's slash", async () => {
    process.env.SITE_SIGNIN_REQUIRED = "on";
    expect(await outcome("//evil.example")).toMatch(/^redirect |^next$/);
    expect(await outcome("/index")).toBe("redirect /sign-in?next=%2Findex");
  });
});

describe("the front page with the gate off", () => {
  it("is let through like every other page", async () => {
    delete process.env.SITE_SIGNIN_REQUIRED;
    expect(await outcome("/")).toBe("next");
    expect(await outcome("/books")).toBe("next");
  });
});
