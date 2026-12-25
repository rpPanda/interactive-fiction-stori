import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { R2Bucket } from "@/src/cloudflare/env";
import { isDrawn, keepRating, plateRating, plateVersion, readPlate, writePlate } from "@/src/plates/files";

const objects = new Map<string, { bytes: Uint8Array; uploaded: Date; contentType?: string }>();
const order: string[] = [];
const bucket: R2Bucket = {
  async head(key) {
    const o = objects.get(key);
    return o ? { size: o.bytes.length, uploaded: o.uploaded, etag: "e" } : null;
  },
  async get(key) {
    const o = objects.get(key);
    return o ? { size: o.bytes.length, uploaded: o.uploaded, etag: "e", arrayBuffer: async () => o.bytes.slice().buffer, text: async () => new TextDecoder().decode(o.bytes) } : null;
  },
  async put(key, value, options) {
    order.push(key);
    const bytes = typeof value === "string" ? new TextEncoder().encode(value) : new Uint8Array((value as ArrayBufferView).buffer, (value as ArrayBufferView).byteOffset, (value as ArrayBufferView).byteLength);
    objects.set(key, { bytes: bytes.slice(), uploaded: new Date(1_700_000_000_000 + order.length), contentType: options?.httpMetadata?.contentType });
  },
  async delete(key) {
    objects.delete(key);
  },
};

vi.mock("@/src/cloudflare/env", () => ({ cloudflareEnv: () => ({ PLATES: bucket }) }));

describe("place pictures in R2", () => {
  const world = randomUUID();
  const place = randomUUID();

  it("writes the rating before the picture under the disk layout's keys, and reads them back", async () => {
    expect(await isDrawn(world, place)).toBe(false);
    expect(await plateRating(world, place)).toBeNull();
    expect(await readPlate(world, place)).toBeNull();

    const bytes = Buffer.from("picture");
    expect(await writePlate(world, place, bytes, "teens")).toBe(`${world}/${place}.webp`);
    expect(order).toEqual([`${world}/${place}.json`, `${world}/${place}.webp`]);
    expect(objects.get(`${world}/${place}.webp`)?.contentType).toBe("image/webp");

    expect(await isDrawn(world, place)).toBe(true);
    expect(await plateRating(world, place)).toBe("teens");
    expect(Buffer.from((await readPlate(world, place))!)).toEqual(bytes);
    expect(await plateVersion(world, place, "teens")).toMatch(/^[0-9a-f]{8}-teens$/);
    expect(await keepRating(world, place, "adults")).toBe(false);
    expect(await readPlate("not-an-id", place)).toBeNull();
  });

  it("keeps another image style of the place beside the default one, each under its own keys", async () => {
    const chalk = "chalk-test@2";
    const keys = [`${world}/${place}.chalk-test.2.json`, `${world}/${place}.chalk-test.2.webp`];
    expect(await isDrawn(world, place, undefined, chalk)).toBe(false);
    expect(await plateRating(world, place, undefined, chalk)).toBeNull();
    expect(await readPlate(world, place, undefined, chalk)).toBeNull();

    const before = order.length;
    expect(await writePlate(world, place, Buffer.from("chalk"), "adults", undefined, chalk)).toBe(keys[1]);
    expect(order.slice(before)).toEqual(keys);
    expect(JSON.parse(new TextDecoder().decode(objects.get(keys[0])!.bytes))).toEqual({ rating: "adults", style: chalk });

    expect(Buffer.from((await readPlate(world, place, undefined, chalk))!)).toEqual(Buffer.from("chalk"));
    expect(Buffer.from((await readPlate(world, place))!)).toEqual(Buffer.from("picture")); // the default style's, untouched
    expect(await plateRating(world, place, undefined, chalk)).toBe("adults");
    expect(await plateRating(world, place)).toBe("teens");
    expect(await plateVersion(world, place, "adults", undefined, chalk)).toMatch(/^[0-9a-f]{8}-adults$/);
    expect(await keepRating(world, place, "everyone", undefined, undefined, chalk)).toBe(false);
    // The default style is also named in full, and a style that is not a pack's id@version names nothing.
    expect(await isDrawn(world, place, undefined, "plate-landscape@1")).toBe(true);
    expect(await readPlate(world, place, undefined, "../etc@1")).toBeNull();
    await expect(writePlate(world, place, Buffer.from("x"), "teens", undefined, "chalk")).rejects.toThrow(/not a place picture address/);
  });
});
