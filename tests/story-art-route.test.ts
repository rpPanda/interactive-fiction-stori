import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/story-art/[version]/[name]/route";
import { storyArtSrc } from "@/lib/story-art";

const WEBP = Buffer.from("RIFF\x04\0\0\0WEBPVP8 ");

describe("shipped story art", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("serves a local public illustration at a versioned, immutable address", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "story-art-"));
    try {
      await writeFile(path.join(dir, "lamplighters-ledger.webp"), WEBP);
      vi.stubEnv("STORY_ART_DIR", dir);
      expect(storyArtSrc("lamplighters-ledger.webp")).toBe("/story-art/v1/lamplighters-ledger.webp");

      const response = await GET(new Request("http://localhost/story-art/v1/lamplighters-ledger.webp"), {
        params: Promise.resolve({ version: "v1", name: "lamplighters-ledger.webp" }),
      } as never);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("image/webp");
      expect(response.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
      expect(Buffer.from(await response.arrayBuffer())).toEqual(WEBP);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("rejects unversioned and unsafe names", async () => {
    for (const params of [
      { version: "v0", name: "cover.webp" },
      { version: "v1", name: "../cover.webp" },
      { version: "v1", name: "cover.png" },
    ]) {
      const response = await GET(new Request("http://localhost/story-art"), { params: Promise.resolve(params) } as never);
      expect(response.status).toBe(404);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
  });
});

it("leaves story art outside the sign-in gate", async () => {
  const { config } = await import("@/proxy");
  const gated = new RegExp(`^${config.matcher[0]}$`);
  expect(gated.test("/story-art/v1/meryton.webp")).toBe(false);
  expect(gated.test("/worlds")).toBe(true);
});
