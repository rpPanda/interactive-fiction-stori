import { readFile } from "node:fs/promises";
import { plateFile, plateFitsRating } from "@/src/plates/files";
import { storyDb } from "@/src/story/service";
import { readiness } from "@/src/world/ready";

const NAME = /^(.+)\.webp$/;

/**
 * A drawn place picture (src/plates). Only the exact `<world id>/<place id>.webp` of a picture that exists is served,
 * and only while the world's rating is no stricter than the one it was drawn under. Cached for an hour, not longer, so
 * a tightened rating takes effect.
 */
export async function GET(_request: Request, { params }: RouteContext<"/plates/[world]/[place]">) {
  const { world, place } = await params;
  const key = NAME.exec(place)?.[1];
  const file = key ? plateFile(world, key) : null;
  const rating = file ? (await readiness(storyDb(), world).catch(() => null))?.rating : null;
  const bytes = file && rating && (await plateFitsRating(world, key!, rating)) ? await readFile(file).catch(() => null) : null;
  if (!bytes?.length) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  return new Response(new Uint8Array(bytes), {
    headers: { "content-type": "image/webp", "cache-control": "public, max-age=3600", "x-content-type-options": "nosniff" },
  });
}
