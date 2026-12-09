import { NextRequest } from "next/server";
import { afterEach, describe, expect, it } from "vitest";
import { proxy } from "@/proxy";
import { nextPath, PASS_COOKIE, passToken, validPass } from "@/src/gate";

const saved = { pass: process.env.SITE_PASSPHRASE, editing: process.env.WORLD_EDITING };
const setEnv = (name: "SITE_PASSPHRASE" | "WORLD_EDITING", value: string | undefined) => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};
afterEach(() => {
  setEnv("SITE_PASSPHRASE", saved.pass);
  setEnv("WORLD_EDITING", saved.editing);
});

describe("the site passphrase's cookie", () => {
  it("is valid only for the server's passphrase, and for nothing when the server has none", async () => {
    setEnv("SITE_PASSPHRASE", "open sesame");
    expect(await validPass(await passToken("open sesame"))).toBe(true);
    expect(await validPass(await passToken("open sesame!"))).toBe(false);
    expect(await validPass("open sesame")).toBe(false);
    expect(await validPass(undefined)).toBe(false);
    setEnv("SITE_PASSPHRASE", undefined);
    expect(await validPass(await passToken("open sesame"))).toBe(false);
  });

  it("holds a hash, not the passphrase", async () => {
    expect(await passToken("open sesame")).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("where entering goes on to", () => {
  it("keeps a path on this site, with its query", () => {
    expect(nextPath("/t/the-empty-tray?x=1")).toBe("/t/the-empty-tray?x=1");
  });

  it("sends anything that could be read as another site to the front page", () => {
    for (const next of ["//evil.example", "/\\evil.example", "/\t/evil.example", "https://evil.example", "evil", "", undefined, ["/a"], "/enter?next=/"]) {
      expect(nextPath(next)).toBe("/");
    }
  });
});

describe("the proxy", () => {
  const at = (path: string, init: { method?: string; cookie?: string } = {}) =>
    new NextRequest(`http://localhost:3000${path}`, { method: init.method, headers: init.cookie ? { cookie: init.cookie } : undefined });
  const passes = (response: Response) => response.headers.get("x-middleware-next") === "1";

  it("passes everything with no passphrase set, except the author's pages without editing and the entry page", async () => {
    setEnv("SITE_PASSPHRASE", undefined);
    setEnv("WORLD_EDITING", undefined);
    expect(passes(await proxy(at("/")))).toBe(true);
    expect(passes(await proxy(at("/", { method: "POST" })))).toBe(true);
    for (const path of ["/worlds/new", "/worlds/new/abc", "/worlds/reading/abc", "/enter"]) expect((await proxy(at(path))).status).toBe(404);
    expect(passes(await proxy(at("/worlds/new-things")))).toBe(true);
    setEnv("WORLD_EDITING", "on");
    expect(passes(await proxy(at("/worlds/new")))).toBe(true);
  });

  it("with a passphrase set, sends a page request without the cookie to /enter and refuses any other", async () => {
    setEnv("SITE_PASSPHRASE", "open sesame");
    const redirected = await proxy(at("/t/the-empty-tray?x=1"));
    expect(redirected.status).toBe(307);
    expect(redirected.headers.get("location")).toBe("http://localhost:3000/enter?next=%2Ft%2Fthe-empty-tray%3Fx%3D1");
    expect((await proxy(at("/", { method: "HEAD" }))).status).toBe(307);
    expect((await proxy(at("/", { method: "POST" }))).status).toBe(401);
    expect((await proxy(at("/", { cookie: `${PASS_COOKIE}=wrong` }))).status).toBe(307);
  });

  it("lets a valid cookie, the entry page and the work route through", async () => {
    setEnv("SITE_PASSPHRASE", "open sesame");
    const cookie = `${PASS_COOKIE}=${await passToken("open sesame")}`;
    expect(passes(await proxy(at("/t/the-empty-tray", { cookie })))).toBe(true);
    expect(passes(await proxy(at("/", { method: "POST", cookie })))).toBe(true);
    expect(passes(await proxy(at("/enter")))).toBe(true);
    expect(passes(await proxy(at("/enter", { method: "POST" })))).toBe(true);
    expect(passes(await proxy(at("/internal/work", { method: "POST" })))).toBe(true);
  });
});
