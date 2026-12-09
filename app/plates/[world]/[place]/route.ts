import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { authorizeWorld } from "@/src/auth/access";
import { plateFile, plateFitsRating } from "@/src/plates/files";
import { storyDb } from "@/src/story/service";
import { readiness } from "@/src/world/ready";

const NAME = /^(.+)\.webp$/;

/**
 * A drawn place picture (src/plates). Only the exact `<world id>/<place id>.webp` of a picture that exists is served,
 * and only while the world's rating is no stricter than the one it was drawn under. Always revalidated (no-cache, with an
 * ETag), so a tightened rating takes effect at once. A world marked ready is public; one not yet (or taken off the shelf)
 * is its owner's, so its pictures are the owner's too.
 */
export async function GET(request: Request, { params }: RouteContext<"/plates/[world]/[place]">) {
  const { world, place } = await params;
  const key = NAME.exec(place)?.[1];
  const file = key ? plateFile(world, key) : null;
  const ready = file ? await readiness(storyDb(), world).catch(() => null) : null;
  const rating = ready?.rating;
  const mayShow = Boolean(rating) && (Boolean(ready?.readyAt) || (await authorizeWorld(world, "view", storyDb())).ok);
  const bytes = file && rating && mayShow && (await plateFitsRating(world, key!, rating)) ? await readFile(file).catch(() => null) : null;
  if (!bytes?.length) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  const etag = `"${createHash("sha1").update(bytes).digest("hex").slice(0, 20)}"`;
  const headers = { etag, "cache-control": "no-cache", "x-content-type-options": "nosniff" };
  if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
  return new Response(new Uint8Array(bytes), { headers: { ...headers, "content-type": "image/webp" } });
}
