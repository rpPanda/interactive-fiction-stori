import { createHash } from "node:crypto";
import { readStoryArt } from "@/src/plates/files";

const CACHE = "public, max-age=31536000, immutable";

/** Shipped illustrations are public; the versioned path makes a year-long cache safe. */
export async function GET(_request: Request, { params }: RouteContext<"/story-art/[version]/[name]">) {
  const { version, name } = await params;
  if (!/^v[1-9]\d*$/.test(version) || !/^[a-z0-9-]+\.webp$/.test(name)) {
    return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  }
  const bytes = await readStoryArt(version, name).catch(() => null);
  if (!bytes?.length) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  const etag = `"${createHash("sha1").update(bytes).digest("hex").slice(0, 20)}"`;
  return new Response(new Uint8Array(bytes), {
    headers: { "content-type": "image/webp", "cache-control": CACHE, etag, "x-content-type-options": "nosniff" },
  });
}
