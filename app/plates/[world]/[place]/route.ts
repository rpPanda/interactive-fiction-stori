import { createHash } from "node:crypto";
import { currentViewer, readableStoryArt } from "@/src/auth/access";
import { visibilityOf, worldAccess, worldListed } from "@/src/publishing/visibility";
import { isPlateId, parsePlateName, plateFitsRating, readPlate } from "@/src/plates/files";
import { storyDb } from "@/src/story/service";
import { readiness } from "@/src/world/ready";

/**
 * A drawn place picture (src/plates). Only the exact `<world id>/<place id>.webp` (the default style) or
 * `<world id>/<place id>.<style id>.<version>.webp` (and, for another kind of picture, `<world id>/<piece id>.<kind>.<style id>.<version>.webp`) of a picture that exists is served: the address names the style, so
 * it serves the same picture until that style's picture of the place is redrawn, whatever another style does. Only while
 * the world's rating is no stricter than the one it was drawn under. Always revalidated (no-cache, with an
 * ETag), so a tightened rating takes effect at once. A listed world's pictures are served to anyone; any other world's only to
 * whoever may open that world (decided from this request's cookies, so such a picture is never shared by a cache). A
 * frontispiece is one edition's, not the world's: it is named by the story's art token (a random id of its own, never the story's), is
 * served only to whoever may read that story (readableStoryArt: its reader, the superadmin, anyone it is shared with), not to
 * the world's author or to anyone who merely may open the world, and is answered, as a missing picture is, with a 404; it is never
 * shared by a cache.
 */
export async function GET(request: Request, { params }: RouteContext<"/plates/[world]/[place]">) {
  const { world, place } = await params;
  const named = parsePlateName(place);
  const exact = named?.ext === "webp" && isPlateId(world);
  const db = storyDb();
  const art = exact && named.kind === "frontispiece";
  const row = exact && !art ? await db.selectFrom("world").select(["owner_id", "visibility", "share_key", "removed_at"]).where("id", "=", world).executeTakeFirst().catch(() => undefined) : undefined;
  const gate = row ? { ...row, visibility: visibilityOf(row.visibility) } : undefined;
  const listed = gate ? worldListed(gate) : false;
  const mayOpen = art ? await readableStoryArt(named.place, world, db).catch(() => false) : gate ? listed || worldAccess(await currentViewer(), gate) !== null : false;
  const rating = exact && mayOpen ? (await readiness(db, world).catch(() => null))?.rating : null;
  const bytes = exact && rating && (await plateFitsRating(world, named.place, rating, undefined, named.style, named.kind)) ? await readPlate(world, named.place, undefined, named.style, named.kind).catch(() => null) : null;
  if (!bytes?.length) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  const etag = `"${createHash("sha1").update(bytes).digest("hex").slice(0, 20)}"`;
  const headers = { etag, "cache-control": listed ? "no-cache" : "private, no-cache", "x-content-type-options": "nosniff" };
  if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
  return new Response(new Uint8Array(bytes), { headers: { ...headers, "content-type": "image/webp" } });
}
