import { createHash } from "node:crypto";
import { currentViewer } from "@/src/auth/access";
import { visibilityOf, worldAccess, worldListed } from "@/src/publishing/visibility";
import { isPlateId, plateFitsRating, readPlate } from "@/src/plates/files";
import { storyDb } from "@/src/story/service";
import { readiness } from "@/src/world/ready";

const NAME = /^(.+)\.webp$/;

/**
 * A drawn place picture (src/plates). Only the exact `<world id>/<place id>.webp` of a picture that exists is served,
 * and only while the world's rating is no stricter than the one it was drawn under. Always revalidated (no-cache, with an
 * ETag), so a tightened rating takes effect at once. A listed world's pictures are served to anyone; any other world's only to
 * whoever may open that world (decided from this request's cookies, so such a picture is never shared by a cache).
 */
export async function GET(request: Request, { params }: RouteContext<"/plates/[world]/[place]">) {
  const { world, place } = await params;
  const key = NAME.exec(place)?.[1];
  const exact = key !== undefined && isPlateId(world) && isPlateId(key);
  const db = storyDb();
  const row = exact ? await db.selectFrom("world").select(["owner_id", "visibility", "share_key", "removed_at"]).where("id", "=", world).executeTakeFirst().catch(() => undefined) : undefined;
  const gate = row ? { ...row, visibility: visibilityOf(row.visibility) } : undefined;
  const listed = gate ? worldListed(gate) : false;
  const mayOpen = gate ? listed || worldAccess(await currentViewer(), gate) !== null : false;
  const rating = exact && mayOpen ? (await readiness(db, world).catch(() => null))?.rating : null;
  const bytes = exact && rating && (await plateFitsRating(world, key, rating)) ? await readPlate(world, key).catch(() => null) : null;
  if (!bytes?.length) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  const etag = `"${createHash("sha1").update(bytes).digest("hex").slice(0, 20)}"`;
  const headers = { etag, "cache-control": listed ? "no-cache" : "private, no-cache", "x-content-type-options": "nosniff" };
  if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
  return new Response(new Uint8Array(bytes), { headers: { ...headers, "content-type": "image/webp" } });
}
