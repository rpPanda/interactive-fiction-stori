// Curated discovery (G4): the sample stories search engines may list, and what /robots.txt, /sitemap.xml, the front page and a
// title's page say of them. An author lets a world's samples be listed (setDiscovery, src/world/ready.ts). PUBLIC_DISCOVERY
// (src/auth/site.ts) is the owner's switch over all of it: off, nothing is listed. A sample is listed only while its world's
// author's choice still holds and a visitor with no account may read it (sharedSample, the check the front page and shared links
// use), so a title withdrawn, removed or unreadable drops out by itself. Everything here is read per request. Server only.
import type { MetadataRoute } from "next";
import type { Db } from "@/src/db";
import { publicDiscoveryOn } from "@/src/auth/site";
import { worldListed } from "@/src/publishing/visibility";
import { discoveryConsent } from "@/src/world/ready";
import { publicOrigin, sharedSample } from "./share";
import { readySlugged, titlesInWorld, type Title } from "./titles";

/** The most sample stories listed from one world, and from all of them. */
const PER_WORLD = 3;
const TOTAL = 12;

/**
 * The sample stories to list now, in a fixed order: worlds oldest ready first, each world's titles in their shelf's order. From each
 * world whose author's choice holds, the titles a visitor with no account may read, at most three a world and twelve in all. None
 * while discovery is off.
 */
export async function indexableTitles(db: Db): Promise<Title[]> {
  if (!publicDiscoveryOn()) return [];
  const listed: Title[] = [];
  for (const world of (await readySlugged(db)).filter(worldListed)) {
    if (listed.length === TOTAL) break;
    if (!(await discoveryConsent(db, world.id)).current) continue;
    let taken = 0;
    for (const title of await titlesInWorld(db, world.id)) {
      if (taken === PER_WORLD || listed.length === TOTAL) break;
      if (await sharedSample(db, title.slug)) {
        listed.push(title);
        taken += 1;
      }
    }
  }
  return listed;
}

/** Everything is disallowed, except the front page and each listed sample's back cover. Disallowed entirely unless discovery is on and the site has an origin. */
export async function robotsFor(db: Db): Promise<MetadataRoute.Robots> {
  const origin = publicOrigin();
  if (!origin || !publicDiscoveryOn()) return { rules: { userAgent: "*", disallow: "/" } };
  const titles = await indexableTitles(db);
  return { rules: { userAgent: "*", allow: ["/$", ...titles.map((title) => `/t/${title.slug}$`)], disallow: "/" }, sitemap: `${origin}/sitemap.xml` };
}

/** Nothing while discovery is off. Otherwise the front page and each listed sample's back cover, on the site's configured origin. */
export async function sitemapFor(db: Db): Promise<MetadataRoute.Sitemap> {
  const origin = publicOrigin();
  if (!origin || !publicDiscoveryOn()) return [];
  return [{ url: `${origin}/` }, ...(await indexableTitles(db)).map((title) => ({ url: `${origin}/t/${title.slug}` }))];
}

/** A title page's robots directive while discovery is on: index and follow if the sitemap lists the title, noindex otherwise. Null (nothing new) while it is off. */
export async function titleRobots(db: Db, slug: string): Promise<{ index: boolean; follow: boolean } | null> {
  if (!publicDiscoveryOn()) return null;
  const listed = (await indexableTitles(db)).some((title) => title.slug === slug);
  return { index: listed, follow: true };
}
