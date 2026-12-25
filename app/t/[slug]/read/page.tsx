import type { Metadata } from "next";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { preload } from "react-dom";
import { Suspense } from "react";
import { comfortOf, SHELL_SCRIPT } from "@/lib/comfort-cookie";
import { lookFontFiles } from "@/lib/look";
import { PUBLISHED } from "@/lib/published-looks";
import { afterOf, liveReadTitle } from "@/lib/read-title";
import { currentViewer } from "@/src/auth/access";
import { plateFor } from "@/src/plates";
import { worldAccess } from "@/src/publishing/visibility";
import { cardOf } from "@/src/story/card";
import { resolveTitleStartPolicy } from "@/src/story/pool";
import { storyDb } from "@/src/story/service";
import { nextEndingTitle, titleBySlug } from "@/src/story/titles";
import { Reader, ReaderShell } from "./Reader";
import { kitForFirstPaint } from "./first-kit";
import { kitWorn } from "./worn-kit";
import "@/lib/font-faces.css";

export const metadata: Metadata = { title: "Reading" };

export default function ReadPage({ params, searchParams }: PageProps<"/t/[slug]/read">) {
  const look = Object.values(PUBLISHED)[0];
  return (
    <Suspense
      fallback={
        <>
          <ReaderShell look={kitWorn(look)} />
          <script dangerouslySetInnerHTML={{ __html: SHELL_SCRIPT }} />
        </>
      }
    >
      <Edition params={params} searchParams={searchParams} />
    </Suspense>
  );
}

/**
 * The reader's own light and text size come from their cookies, so the first paint is already theirs (lib/comfort-cookie.ts),
 * and so is the kit: the one the story they have open pinned, where a cookie names a story begun from this title (first-kit.ts),
 * else the title's own look. An earlier copy (?copy=N) is painted in the published look, since the URL does not name its story: the reader
 * asks for that copy's kit once it is in the browser (readStoryKit). A title that has left the shelf gives the page no title: it goes on
 * from what the reader's own edition kept, in the published look.
 */
async function Edition({ params, searchParams }: Pick<PageProps<"/t/[slug]/read">, "params" | "searchParams">) {
  await connection();
  const { slug } = await params;
  const { copy } = await searchParams;
  const db = storyDb();
  const viewer = await currentViewer();
  const title = await titleBySlug(db, slug, { readerId: viewer.readerId });
  // A title in a world this viewer may not open is as good as gone from the shelf: nothing of its world is read.
  const found = title && worldAccess(viewer, title.world.gate) ? title : null;
  // What the title takes of this reader's terms (the same policy the edition page shows): the begin sends only those.
  const policy = found ? await resolveTitleStartPolicy(db, found.planId, { readerId: viewer.readerId }) : null;
  const jar = await cookies();
  const read = (name: string) => jar.get(name)?.value;
  // Named as Reader.tsx reads it (the first value, digits only). The cookie names this edition's story, not a copy's, so a copy wears the published look.
  const copyParam = Array.isArray(copy) ? copy[0] : copy;
  const kit = found && !/^\d+$/.test(copyParam ?? "") ? await kitForFirstPaint(db, found, read) : kitWorn(Object.values(PUBLISHED)[0]);
  for (const href of lookFontFiles(kit)) preload(href, { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
  const card = found ? cardOf(found, await plateFor(db, found)) : null;
  const next = found ? await nextEndingTitle(db, found.world.id, slug, new Date()) : null;
  const nextCard = next ? cardOf(next, await plateFor(db, next)) : null;

  const first = comfortOf(read);
  return (
    <Suspense fallback={<ReaderShell look={kit} first={first} />}>
      <Reader slug={slug} title={card ? liveReadTitle(card) : null} story={null} look={kit} first={first} policy={policy} after={afterOf(nextCard, found ? { href: `/w/${found.world.slug}/yours`, world: found.world.name } : null)} />
    </Suspense>
  );
}
