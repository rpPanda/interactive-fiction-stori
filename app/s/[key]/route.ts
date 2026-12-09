import { rememberLinkKey } from "@/src/publishing/links";
import { SHARE_KEY } from "@/src/publishing/visibility";
import { storyDb } from "@/src/story/service";
import { readySlugged } from "@/src/story/titles";

const notFound = () => new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });

/**
 * A world's share link (`/s/<key>`). The key is remembered in this browser's cookie and the reader sent on to the world's
 * page, so the key never stays in an address bar or a Referer. Only an unlisted or public world that is ready and not
 * taken down answers; anything else, a malformed key included, is the same plain 404.
 */
export async function GET(_request: Request, { params }: RouteContext<"/s/[key]">) {
  const { key } = await params;
  if (!SHARE_KEY.test(key)) return notFound();
  const world = (await readySlugged(storyDb())).find((w) => w.share_key === key);
  if (!world || world.visibility === "private" || world.removed_at) return notFound();
  await rememberLinkKey(key);
  return new Response(null, { status: 303, headers: { location: `/w/${world.slug}`, "cache-control": "no-store", "referrer-policy": "no-referrer" } });
}
