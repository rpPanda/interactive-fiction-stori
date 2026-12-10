import type { Metadata } from "next";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { preload } from "react-dom";
import { Suspense } from "react";
import { comfortOf } from "@/lib/comfort-cookie";
import { lookFontFiles } from "@/lib/look";
import { PUBLISHED } from "@/lib/published-looks";
import { afterOf, liveReadTitle } from "@/lib/read-title";
import { currentViewer } from "@/src/auth/access";
import { plateFor } from "@/src/plates";
import { worldAccess } from "@/src/publishing/visibility";
import { cardOf } from "@/src/story/card";
import { currentKitForWorld } from "@/src/looks/current";
import { storyDb } from "@/src/story/service";
import { nextTitle, titleBySlug } from "@/src/story/titles";
import { Reader, ReaderShell } from "./Reader";
import { kitWorn } from "./worn-kit";
import "@/lib/font-faces.css";

export const metadata: Metadata = { title: "Reading" };

export default function ReadPage({ params }: PageProps<"/t/[slug]/read">) {
  const look = Object.values(PUBLISHED)[0];
  return (
    <Suspense fallback={<ReaderShell look={kitWorn(look)} />}>
      <Edition params={params} />
    </Suspense>
  );
}

/**
 * The reader's own light and text size come from their cookies, so the first paint is already theirs (lib/comfort-cookie.ts).
 * The title and its world's kit are read per request: the kit the world's log records for a new story, which a story already
 * begun swaps for the one it pinned (readStoryKit). A title that has left the shelf gives the page no title: it goes on from
 * what the reader's own edition kept, in the published look.
 */
async function Edition({ params }: Pick<PageProps<"/t/[slug]/read">, "params">) {
  await connection();
  const { slug } = await params;
  const db = storyDb();
  const title = await titleBySlug(db, slug, { readerId: (await currentViewer()).readerId });
  // A title in a world this viewer may not open is as good as gone from the shelf: nothing of its world is read.
  const found = title && worldAccess(await currentViewer(), title.world.gate) ? title : null;
  const kit = found ? await currentKitForWorld(found.world.id) : kitWorn(Object.values(PUBLISHED)[0]);
  for (const href of lookFontFiles(kit)) preload(href, { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
  const card = found ? cardOf(found) : null;
  const next = found ? await nextTitle(db, found.world.id, slug) : null;
  const nextCard = next ? cardOf(next, await plateFor(db, next)) : null;

  const jar = await cookies();
  const first = comfortOf((name) => jar.get(name)?.value);
  return (
    <Suspense fallback={<ReaderShell look={kit} first={first} />}>
      <Reader slug={slug} title={card ? liveReadTitle(card) : null} story={null} look={kit} first={first} after={afterOf(nextCard, found ? { href: `/w/${found.world.slug}/yours`, world: found.world.name } : null)} />
    </Suspense>
  );
}
